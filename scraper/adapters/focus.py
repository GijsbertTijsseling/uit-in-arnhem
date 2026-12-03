import html
import json
import re
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from typing import List, Optional, Dict, Any, Tuple
from zoneinfo import ZoneInfo

import httpx

from scraper.adapters.base import BaseAdapter
from scraper.models import ScrapedEvent, ScrapedPerformance
from scraper.config import logger

AMSTERDAM_TZ = ZoneInfo("Europe/Amsterdam")

GRAPHQL_ENDPOINT = "https://backend.focusarnhem.nl/wp/graphql"
TICKET_SHOP_URL = "https://tickets.focusarnhem.nl/shop/tickets-new.php?showid={show_id}"

INTERNAL_TARIFF_KEYWORDS = (
    "medewerker",
    "bestuur",
    "vrijwilliger",
    "joker",
    "vrijkaart",
    "pers",
    "complimentary",
    "intern",
    "gast",
)

TARIFF_LABEL_NORMALIZATION = {
    "f pas": "F-pas",
    "f-pas": "F-pas",
    "cineville": "Cineville",
    "we are public": "We Are Public",
}

# Query all five Ticketlab filters so we capture both the weekly film program
# (typically published Thu–Wed) AND all specials, junior films, and presale
# screenings scheduled months ahead.
TICKETLAB_FILTERS = ("ALL", "THIS_WEEK", "SPECIAL", "EXPECTED", "JUNIOR")

MOVIES_QUERY = """
query GetFocusMovies($first: Int, $after: String, $filter: TicketlabFilter) {
  movies(first: $first, after: $after, where: { language: NL, ticketlabFilter: $filter }) {
    pageInfo {
      hasNextPage
      endCursor
    }
    nodes {
      databaseId
      title
      slug
      link
      excerpt
      movieInfo {
        synopsis
        notice
        textLabel
      }
      eventData {
        id
        year
        runtime
        country
        languages
        subtitles
        director
        rating
        expectedDate
      }
      movieAudiences {
        nodes {
          name
          slug
        }
      }
      movieBadges {
        nodes {
          name
          slug
        }
      }
      performances {
        id
        startAt
        endAt
        facility
        status
        ticketStatus
        isSpecial
      }
      featuredImage {
        node {
          sourceUrl
        }
      }
    }
  }
}
"""

FACILITY_LABELS = {
    "F1": "Focus Zaal 1",
    "F2": "Focus Zaal 2",
    "F3": "Focus Zaal 3",
    "F4": "Focus Zaal 4",
    "F5": "Focus Zaal 5",
    "DAK": "Focus Openlucht (Dak)",
}


def _parse_ticketlab_dt(value: Optional[str]) -> Optional[datetime]:
    """Parse Ticketlab YYYYMMDDHHMM local Europe/Amsterdam timestamps."""
    if not value or len(value) < 12:
        return None
    try:
        naive = datetime.strptime(value[:12], "%Y%m%d%H%M")
        return naive.replace(tzinfo=AMSTERDAM_TZ)
    except ValueError:
        return None


def _strip_html(raw: Optional[str]) -> str:
    if not raw:
        return ""
    text = re.sub(r"<[^>]+>", " ", raw)
    text = html.unescape(text)
    return re.sub(r"\s+", " ", text).strip()


def _format_facility(facility: Optional[str]) -> Optional[str]:
    if not facility:
        return None
    key = facility.strip().upper()
    if key in FACILITY_LABELS:
        return FACILITY_LABELS[key]
    m = re.match(r"^F(\d+)$", key)
    if m:
        return f"Focus Zaal {m.group(1)}"
    return facility.strip()


def _is_explicitly_free_notice(notice: Optional[str]) -> bool:
    """Return True only when the notice explicitly states free admission (not free coffee/craft activity)."""
    if not notice:
        return False
    lower = notice.lower()
    free_admission_patterns = (
        r"\bgratis\s+(?:toegang|entree)\b",
        r"\b(?:toegang|entree)\s+is\s+gratis\b",
        r"\bvrije\s+(?:toegang|entree|inloop)\b",
    )
    if not any(re.search(pat, lower) for pat in free_admission_patterns):
        return False
    # Exclude conditional free admission (e.g. "gratis toegang met Cineville/Gelrepas")
    conditional_patterns = (r"\bmet\s+(?:de\s+|een\s+)?(?:cineville|gelrepas|pas)\b", r"\bop\s+vertoon\b")
    if any(re.search(pat, lower) for pat in conditional_patterns):
        return False
    return True


def _extract_price_from_notice(notice: Optional[str]) -> Optional[float]:
    """Extract an explicit euro price from a special notice if mentioned."""
    if not notice:
        return None
    m = re.search(r"€\s*(\d+(?:[.,]\d{1,2})?)", notice)
    if not m:
        return None
    try:
        return float(m.group(1).replace(",", "."))
    except ValueError:
        return None


def _normalize_tariff_label(raw: str) -> str:
    cleaned = re.sub(r"\s+", " ", raw).strip()
    return TARIFF_LABEL_NORMALIZATION.get(cleaned.lower(), cleaned)


def _fetch_show_tariffs(
    show_id: int, headers: Dict[str, str]
) -> Tuple[Optional[float], List[Dict[str, Any]]]:
    """
    Fetch public visitor ticket tariffs for a Focus Ticketlab show_id.
    Returns (normal_price, public_tariffs_list).
    """
    url = TICKET_SHOP_URL.format(show_id=show_id)
    try:
        resp = httpx.get(url, headers=headers, follow_redirects=True, timeout=15.0)
        resp.raise_for_status()
        body = resp.text
    except Exception as e:
        logger.debug(f"Could not fetch Focus ticket tariffs for show {show_id}: {e}")
        return None, []

    m = re.search(r'\{"\d+":\{"id":\d+', body)
    if not m:
        return None, []

    try:
        raw_types, _ = json.JSONDecoder().raw_decode(body, m.start())
    except Exception:
        return None, []

    public_tariffs: List[Dict[str, Any]] = []
    seen_labels = set()
    normal_price: Optional[float] = None
    fallback_unrestricted_price: Optional[float] = None

    for item in raw_types.values():
        if not isinstance(item, dict):
            continue
        if item.get("restricted"):
            continue
        desc = (item.get("description") or "").strip()
        if not desc:
            continue
        lower_desc = desc.lower()
        requires = item.get("requires") or {}
        req_type = (requires.get("type") or "").lower() if isinstance(requires, dict) else ""

        # Skip coupon / internal staff / board tariffs
        if req_type == "coupon":
            continue
        if any(kw in lower_desc for kw in INTERNAL_TARIFF_KEYWORDS):
            continue

        try:
            price = round(float(item.get("price", 0)) + float(item.get("surcharge", 0)), 2)
        except (TypeError, ValueError):
            continue

        label = _normalize_tariff_label(desc)
        if label.lower() in seen_labels:
            continue
        seen_labels.add(label.lower())

        public_tariffs.append({"label": label, "price": price})

        if lower_desc == "normaal" or lower_desc.startswith("normaal "):
            normal_price = price
        elif not req_type and fallback_unrestricted_price is None and price > 0:
            fallback_unrestricted_price = price

    # Order tariffs nicely: Normaal first, then CJP/Student/Kind, then passes (F-pas, Gelrepas, Cineville)
    def _tariff_sort_key(t: Dict[str, Any]) -> Tuple[int, float, str]:
        l = t["label"].lower()
        if l.startswith("normaal"):
            return (0, -t["price"], l)
        if any(k in l for k in ("cjp", "student", "scholier", "kind", "jeugd")):
            return (1, t["price"], l)
        if "f-pas" in l:
            return (2, t["price"], l)
        if "gelrepas" in l:
            return (3, t["price"], l)
        if "cineville" in l:
            return (4, t["price"], l)
        return (5, t["price"], l)

    public_tariffs.sort(key=_tariff_sort_key)

    resolved_normal = normal_price if normal_price is not None else fallback_unrestricted_price
    return resolved_normal, public_tariffs


class FocusAdapter(BaseAdapter):
    """
    Adapter for Focus Filmtheater Arnhem (https://www.focusarnhem.nl/films).
    Queries the public WordPress/Ticketlab GraphQL API across all active
    Ticketlab filters (NL language only) and groups all upcoming screenings
    per movie into ScrapedEvent.performances.
    """

    def _query_filter(self, client: httpx.Client, ticketlab_filter: str) -> List[Dict[str, Any]]:
        nodes: List[Dict[str, Any]] = []
        after: Optional[str] = None
        max_pages = 10

        for _ in range(max_pages):
            resp = client.post(
                GRAPHQL_ENDPOINT,
                json={
                    "query": MOVIES_QUERY,
                    "variables": {
                        "first": 100,
                        "after": after,
                        "filter": ticketlab_filter,
                    },
                },
            )
            resp.raise_for_status()
            payload = resp.json()

            if payload.get("errors"):
                logger.warning(
                    f"Focus GraphQL errors for filter {ticketlab_filter}: {payload['errors']}"
                )
                break

            movies_conn = (payload.get("data") or {}).get("movies") or {}
            page_nodes = movies_conn.get("nodes") or []
            nodes.extend(page_nodes)

            page_info = movies_conn.get("pageInfo") or {}
            if not page_info.get("hasNextPage"):
                break
            after = page_info.get("endCursor")

        return nodes

    def _build_rich_description(self, node: Dict[str, Any]) -> str:
        movie_info = node.get("movieInfo") or {}
        event_data = node.get("eventData") or {}

        parts: List[str] = []

        synopsis = (movie_info.get("synopsis") or "").strip()
        excerpt = (node.get("excerpt") or "").strip()

        if synopsis:
            parts.append(synopsis)
        elif excerpt:
            parts.append(excerpt)

        notice = (movie_info.get("notice") or "").strip()
        if notice:
            parts.append(f"<p><strong>Let op:</strong> {html.escape(notice)}</p>")

        # Film metadata block
        meta_items: List[str] = []
        if event_data.get("director"):
            meta_items.append(f"<li><strong>Regie:</strong> {html.escape(str(event_data['director']))}</li>")
        if event_data.get("year"):
            meta_items.append(f"<li><strong>Jaar:</strong> {event_data['year']}</li>")
        if event_data.get("runtime"):
            meta_items.append(f"<li><strong>Speelduur:</strong> {event_data['runtime']} minuten</li>")
        if event_data.get("country"):
            meta_items.append(f"<li><strong>Land:</strong> {html.escape(str(event_data['country']))}</li>")

        languages = event_data.get("languages") or []
        if languages:
            meta_items.append(
                f"<li><strong>Taal:</strong> {html.escape(', '.join(str(l) for l in languages))}</li>"
            )

        subtitles = event_data.get("subtitles") or []
        if subtitles:
            meta_items.append(
                f"<li><strong>Ondertiteling:</strong> {html.escape(', '.join(str(s) for s in subtitles))}</li>"
            )

        if meta_items:
            parts.append("<h3>Filmgegevens</h3><ul>" + "".join(meta_items) + "</ul>")

        return "\n".join(parts)

    def scrape(self, limit: Optional[int] = None) -> List[ScrapedEvent]:
        logger.info("Starting Focus Filmtheater Arnhem GraphQL scrape...")
        now_local = datetime.now(AMSTERDAM_TZ)
        today_start = now_local.replace(hour=0, minute=0, second=0, microsecond=0)

        movies_by_id: Dict[int, Dict[str, Any]] = {}

        graphql_headers = {
            **self.headers,
            "Content-Type": "application/json",
            "Accept": "application/json",
        }

        with httpx.Client(timeout=25.0, headers=graphql_headers, follow_redirects=True) as client:
            for flt in TICKETLAB_FILTERS:
                try:
                    nodes = self._query_filter(client, flt)
                    logger.info(f"Focus filter {flt}: fetched {len(nodes)} movies")
                    for node in nodes:
                        db_id = node.get("databaseId")
                        if not db_id:
                            continue
                        if db_id not in movies_by_id:
                            movies_by_id[db_id] = node
                        else:
                            # Merge any performances we haven't seen yet
                            existing_perfs = movies_by_id[db_id].get("performances") or []
                            existing_ids = {p.get("id") for p in existing_perfs}
                            for p in (node.get("performances") or []):
                                if p.get("id") not in existing_ids:
                                    existing_perfs.append(p)
                                    existing_ids.add(p.get("id"))
                            movies_by_id[db_id]["performances"] = existing_perfs
                except Exception as e:
                    logger.error(f"Error querying Focus GraphQL filter {flt}: {e}")

        events: List[ScrapedEvent] = []

        for db_id, node in movies_by_id.items():
            raw_perfs = node.get("performances") or []
            if not raw_perfs:
                continue

            movie_link = (node.get("link") or "").strip()
            if not movie_link:
                slug = node.get("slug") or str(db_id)
                movie_link = f"https://www.focusarnhem.nl/agenda/{slug}"

            parsed_perfs_with_ids: List[Tuple[Optional[int], ScrapedPerformance]] = []
            seen_perf_keys = set()

            for p in raw_perfs:
                start_dt = _parse_ticketlab_dt(p.get("startAt"))
                if not start_dt:
                    continue
                end_dt = _parse_ticketlab_dt(p.get("endAt"))

                # Keep screenings from today onwards
                effective_end = end_dt or start_dt
                if effective_end < today_start:
                    continue

                perf_key = (start_dt.isoformat(), p.get("facility"))
                if perf_key in seen_perf_keys:
                    continue
                seen_perf_keys.add(perf_key)

                ticket_status = (p.get("ticketStatus") or "").lower()
                is_sold_out = "sold" in ticket_status or "uitverkocht" in ticket_status

                perf_id = p.get("id")
                perf_ticket_url = (
                    f"https://www.focusarnhem.nl/tickets/{perf_id}" if perf_id else movie_link
                )

                parsed_perfs_with_ids.append(
                    (
                        perf_id,
                        ScrapedPerformance(
                            start_date=start_dt,
                            end_date=end_dt,
                            ticket_url=perf_ticket_url,
                            is_sold_out=is_sold_out,
                            venue_sublocation=_format_facility(p.get("facility")),
                        ),
                    )
                )

            if not parsed_perfs_with_ids:
                continue

            # Sort screenings chronologically
            parsed_perfs_with_ids.sort(key=lambda pair: pair[1].start_date)
            first_show_id = next((pid for pid, _ in parsed_perfs_with_ids if pid), None)
            parsed_perfs = [perf for _, perf in parsed_perfs_with_ids]

            first_perf = parsed_perfs[0]
            last_perf = parsed_perfs[-1]

            title = self.clean_text(html.unescape(node.get("title") or "Film"))
            movie_info = node.get("movieInfo") or {}
            event_data = node.get("eventData") or {}

            short_desc = _strip_html(node.get("excerpt")) or _strip_html(movie_info.get("synopsis"))
            if len(short_desc) > 220:
                short_desc = short_desc[:217].rsplit(" ", 1)[0] + "..."

            full_desc = self._build_rich_description(node)

            featured_img = ((node.get("featuredImage") or {}).get("node") or {}).get("sourceUrl")

            # Determine price (Focus standard ticket or explicit special notice price)
            notice_text = movie_info.get("notice") or ""
            notice_price = _extract_price_from_notice(notice_text)
            is_free = notice_price == 0.0 or _is_explicitly_free_notice(notice_text)
            price_type = "free" if is_free else "paid"
            price_val = 0.0 if is_free else notice_price

            source_id = f"focus-{db_id}"
            production_id = f"focus-{node.get('slug') or db_id}"

            event = ScrapedEvent(
                source=self.config.slug,
                source_id=source_id,
                source_url=movie_link,
                title=title,
                short_description=short_desc or f"{title} in Focus Filmtheater Arnhem",
                description=full_desc or short_desc,
                hero_image_url=featured_img,
                start_date=first_perf.start_date,
                end_date=last_perf.end_date or last_perf.start_date,
                venue_name=self.config.default_venue_name,
                venue_address=self.config.default_venue_address,
                venue_city=self.config.default_venue_city,
                price_type=price_type,
                price=price_val,
                ticket_url=movie_link,
                category_slug="film",
                production_id=production_id,
                performances=parsed_perfs,
                raw_data={
                    "database_id": db_id,
                    "first_show_id": first_show_id,
                    "event_data": event_data,
                    "is_special": any(bool(p.get("isSpecial")) for p in raw_perfs),
                    "audiences": [a.get("name") for a in ((node.get("movieAudiences") or {}).get("nodes") or [])],
                    "badges": [b.get("name") for b in ((node.get("movieBadges") or {}).get("nodes") or [])],
                },
            )
            events.append(event)

            if limit and len(events) >= limit:
                break

        # Concurrently enrich each movie with live Ticketlab ticket prices & public tariffs
        logger.info(f"Enriching {len(events)} Focus films with live Ticketlab prices...")
        enriched_prices = 0
        with ThreadPoolExecutor(max_workers=8) as executor:
            future_to_event = {}
            for ev in events:
                sid = (ev.raw_data or {}).get("first_show_id")
                if sid:
                    future_to_event[executor.submit(_fetch_show_tariffs, sid, self.headers)] = ev

            for future in as_completed(future_to_event):
                ev = future_to_event[future]
                try:
                    normal_price, public_tariffs = future.result()
                    if normal_price is not None:
                        ev.price = normal_price
                        ev.price_type = "free" if normal_price == 0.0 else "paid"
                        enriched_prices += 1
                    if public_tariffs and ev.performances:
                        ev.performances[0].tariffs = public_tariffs
                except Exception as e:
                    logger.debug(f"Price enrichment failed for {ev.title}: {e}")

        # Sort movies by earliest upcoming screening
        events.sort(key=lambda e: e.start_date)
        logger.info(
            f"Focus scrape complete: {len(events)} films ({enriched_prices} with live prices) "
            f"and {sum(len(e.performances) for e in events)} total upcoming screenings."
        )
        return events

