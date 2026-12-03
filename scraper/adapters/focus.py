import html
import re
from datetime import datetime, timezone
from typing import List, Optional, Dict, Any
from zoneinfo import ZoneInfo

import httpx

from scraper.adapters.base import BaseAdapter
from scraper.models import ScrapedEvent, ScrapedPerformance
from scraper.config import logger

AMSTERDAM_TZ = ZoneInfo("Europe/Amsterdam")

GRAPHQL_ENDPOINT = "https://backend.focusarnhem.nl/wp/graphql"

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

            parsed_perfs: List[ScrapedPerformance] = []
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

                parsed_perfs.append(
                    ScrapedPerformance(
                        start_date=start_dt,
                        end_date=end_dt,
                        ticket_url=movie_link,
                        is_sold_out=is_sold_out,
                        venue_sublocation=_format_facility(p.get("facility")),
                    )
                )

            if not parsed_perfs:
                continue

            # Sort screenings chronologically
            parsed_perfs.sort(key=lambda perf: perf.start_date)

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
                    "event_data": event_data,
                    "is_special": any(bool(p.get("isSpecial")) for p in raw_perfs),
                    "audiences": [a.get("name") for a in ((node.get("movieAudiences") or {}).get("nodes") or [])],
                    "badges": [b.get("name") for b in ((node.get("movieBadges") or {}).get("nodes") or [])],
                },
            )
            events.append(event)

            if limit and len(events) >= limit:
                break

        # Sort movies by earliest upcoming screening
        events.sort(key=lambda e: e.start_date)
        logger.info(
            f"Focus scrape complete: {len(events)} films with "
            f"{sum(len(e.performances) for e in events)} total upcoming screenings."
        )
        return events

