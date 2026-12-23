'use client';

import React, { useState, useMemo, useRef, useEffect } from 'react';
import Link from 'next/link';
import { SafeImage as Image } from '@/components/ui/SafeImage';
import { AgendaItem, EventPerformance } from '@/types';
import { DateFilterStrip } from '@/components/agenda/DateFilterStrip';
import { Pagination } from '@/components/common/Pagination';
import { Button } from '@/components/ui/Button';
import { formatTime, isLogoFallbackImage } from '@/lib/utils';
import { Search, Film, X, MapPin, Clock, Calendar } from 'lucide-react';

const FILMS_PER_PAGE = 24;

interface BioscoopAgendaClientProps {
  initialFilms: AgendaItem[];
  defaultFilter?: string;
  defaultPage?: number;
}

interface FilmWithMatchingShowtimes {
  film: AgendaItem;
  matchingPerformances: EventPerformance[];
  nextShowtime: Date;
}

function getDateWindow(
  selectedDateFilter: string,
  customStartDate: string,
  customEndDate: string
): { start: Date | null; end: Date | null; isSingleDay: boolean } {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  if (selectedDateFilter === 'today' || selectedDateFilter === 'vandaag') {
    const endOfToday = new Date(today);
    endOfToday.setHours(23, 59, 59, 999);
    return { start: today, end: endOfToday, isSingleDay: true };
  }

  if (selectedDateFilter === 'tomorrow' || selectedDateFilter === 'morgen') {
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const endOfTomorrow = new Date(tomorrow);
    endOfTomorrow.setHours(23, 59, 59, 999);
    return { start: tomorrow, end: endOfTomorrow, isSingleDay: true };
  }

  if (selectedDateFilter === 'weekend') {
    const dayOfWeek = today.getDay();
    const friday = new Date(today);
    const sunday = new Date(today);

    if (dayOfWeek === 6 || dayOfWeek === 0) {
      friday.setHours(0, 0, 0, 0);
      sunday.setDate(today.getDate() + (dayOfWeek === 0 ? 0 : 1));
      sunday.setHours(23, 59, 59, 999);
    } else {
      const fridayDiff = 5 - dayOfWeek;
      friday.setDate(today.getDate() + fridayDiff);
      friday.setHours(0, 0, 0, 0);
      sunday.setDate(friday.getDate() + 2);
      sunday.setHours(23, 59, 59, 999);
    }
    return { start: friday, end: sunday, isSingleDay: false };
  }

  if (selectedDateFilter === 'this_week') {
    const endOfWeek = new Date(today);
    endOfWeek.setDate(endOfWeek.getDate() + 7);
    endOfWeek.setHours(23, 59, 59, 999);
    return { start: today, end: endOfWeek, isSingleDay: false };
  }

  if (selectedDateFilter === 'next_week') {
    const startNextWeek = new Date(today);
    startNextWeek.setDate(startNextWeek.getDate() + 7);
    const endNextWeek = new Date(startNextWeek);
    endNextWeek.setDate(endNextWeek.getDate() + 7);
    endNextWeek.setHours(23, 59, 59, 999);
    return { start: startNextWeek, end: endNextWeek, isSingleDay: false };
  }

  if (selectedDateFilter === 'custom') {
    const startBoundary = customStartDate ? new Date(`${customStartDate}T00:00:00`) : null;
    const endBoundary = customEndDate ? new Date(`${customEndDate}T23:59:59.999`) : null;
    const isSingleDay = Boolean(customStartDate && customStartDate === customEndDate);
    return { start: startBoundary, end: endBoundary, isSingleDay };
  }

  return { start: today, end: null, isSingleDay: false };
}

function formatShortDay(isoDate: string): string {
  const d = new Date(isoDate);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('nl-NL', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

function shortenSublocation(sub?: string): string {
  if (!sub) return '';
  return sub.replace(/^Focus\s+/i, '');
}

export function BioscoopAgendaClient({
  initialFilms,
  defaultFilter = 'all',
  defaultPage = 1,
}: BioscoopAgendaClientProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDateFilter, setSelectedDateFilter] = useState(
    defaultFilter === 'vandaag'
      ? 'today'
      : defaultFilter === 'morgen'
        ? 'tomorrow'
        : defaultFilter
  );
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [currentPage, setCurrentPage] = useState(defaultPage);
  const resultsTopRef = useRef<HTMLDivElement>(null);

  const dateWindow = useMemo(
    () => getDateWindow(selectedDateFilter, customStartDate, customEndDate),
    [selectedDateFilter, customStartDate, customEndDate]
  );

  const filteredFilms = useMemo<FilmWithMatchingShowtimes[]>(() => {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    const results: FilmWithMatchingShowtimes[] = [];

    for (const film of initialFilms) {
      // 1. Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesTitle = film.title.toLowerCase().includes(q);
        const matchesShort = film.short_description?.toLowerCase().includes(q) || false;
        const matchesFull = film.full_description?.toLowerCase().includes(q) || false;
        const matchesVenue = film.venue_name?.toLowerCase().includes(q) || false;
        if (!matchesTitle && !matchesShort && !matchesFull && !matchesVenue) {
          continue;
        }
      }

      // 2. Match individual performances against date window
      const allPerfs: EventPerformance[] =
        film.performances && film.performances.length > 0
          ? film.performances
          : [
              {
                start_date: film.start_date,
                end_date: film.end_date,
                ticket_url: film.ticket_url,
              },
            ];

      const matching = allPerfs
        .filter((perf) => {
          const pStart = new Date(perf.start_date);
          if (isNaN(pStart.getTime())) return false;
          if (pStart < todayStart) return false;

          if (dateWindow.start && pStart < dateWindow.start) return false;
          if (dateWindow.end && pStart > dateWindow.end) return false;
          return true;
        })
        .sort((a, b) => new Date(a.start_date).getTime() - new Date(b.start_date).getTime());

      if (matching.length === 0) continue;

      results.push({
        film,
        matchingPerformances: matching,
        nextShowtime: new Date(matching[0].start_date),
      });
    }

    // Sort films chronologically by their next matching screening
    results.sort((a, b) => a.nextShowtime.getTime() - b.nextShowtime.getTime());
    return results;
  }, [initialFilms, searchQuery, dateWindow]);

  const totalMatchingScreenings = useMemo(
    () => filteredFilms.reduce((sum, item) => sum + item.matchingPerformances.length, 0),
    [filteredFilms]
  );

  const totalPages = Math.max(1, Math.ceil(filteredFilms.length / FILMS_PER_PAGE));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);

  const paginatedFilms = useMemo(() => {
    const startIndex = (safePage - 1) * FILMS_PER_PAGE;
    return filteredFilms.slice(startIndex, startIndex + FILMS_PER_PAGE);
  }, [filteredFilms, safePage]);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (safePage > 1) {
      url.searchParams.set('page', String(safePage));
    } else {
      url.searchParams.delete('page');
    }
    window.history.replaceState(null, '', url.toString());
  }, [safePage]);

  const handlePageChange = (page: number) => {
    const clamped = Math.min(Math.max(1, page), totalPages);
    setCurrentPage(clamped);
    resultsTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const resetFilters = () => {
    setSelectedDateFilter('all');
    setSearchQuery('');
    setCustomStartDate('');
    setCustomEndDate('');
    setCurrentPage(1);
  };

  return (
    <div className="space-y-8">
      {/* Search & Date Filter Controls */}
      <div className="bg-surface rounded-3xl p-6 border border-border-warm shadow-card space-y-5">
        <div className="relative">
          <Search className="w-5 h-5 text-ink-muted absolute left-4 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setCurrentPage(1);
            }}
            placeholder="Zoek op filmtitel, regisseur of onderwerp..."
            className="w-full pl-12 pr-10 py-3.5 bg-surface-subtle border border-border-warm rounded-2xl text-sm font-medium text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-[#FF4F00] focus:bg-surface transition-all"
          />
          {searchQuery && (
            <button
              type="button"
              aria-label="Wis zoekopdracht"
              onClick={() => {
                setSearchQuery('');
                setCurrentPage(1);
              }}
              className="absolute right-3.5 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <DateFilterStrip
          selectedFilter={selectedDateFilter}
          onSelectFilter={(filter) => {
            setSelectedDateFilter(filter);
            setCurrentPage(1);
            if (filter !== 'custom') {
              setCustomStartDate('');
              setCustomEndDate('');
            }
          }}
          startDate={customStartDate}
          endDate={customEndDate}
          onDateRangeChange={(start, end) => {
            setCustomStartDate(start);
            setCustomEndDate(end);
            setSelectedDateFilter('custom');
            setCurrentPage(1);
          }}
        />
      </div>

      {/* Results Header */}
      <div ref={resultsTopRef} className="scroll-mt-24 flex items-center justify-between gap-4">
        <p className="text-sm font-semibold text-ink-muted">
          {filteredFilms.length} {filteredFilms.length === 1 ? 'film' : 'films'} ·{' '}
          {totalMatchingScreenings}{' '}
          {totalMatchingScreenings === 1 ? 'voorstelling' : 'voorstellingen'}
          {totalPages > 1 && (
            <span className="font-medium">
              {' '}
              · Pagina {safePage} van {totalPages}
            </span>
          )}
        </p>

        {(selectedDateFilter !== 'all' || searchQuery || customStartDate || customEndDate) && (
          <button
            onClick={resetFilters}
            type="button"
            className="text-xs font-bold text-[#FF4F00] hover:underline cursor-pointer"
          >
            Filters wissen
          </button>
        )}
      </div>

      {/* Films Grid */}
      {filteredFilms.length > 0 ? (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {paginatedFilms.map(({ film, matchingPerformances, nextShowtime }) => {
              const isFallback = isLogoFallbackImage(film.hero_image_url);
              const day = nextShowtime.getDate();
              const month = nextShowtime
                .toLocaleDateString('nl-NL', { month: 'short' })
                .toUpperCase();
              const weekday = nextShowtime.toLocaleDateString('nl-NL', { weekday: 'short' });
              const visiblePerfs = matchingPerformances.slice(0, 4);
              const extraCount = matchingPerformances.length - visiblePerfs.length;

              return (
                <Link
                  key={film.id}
                  href={`/agenda/${film.slug}`}
                  className="group flex flex-col bg-surface rounded-2xl overflow-hidden border border-border-warm shadow-card hover:shadow-card-hover transition-all duration-300 hover:-translate-y-0.5"
                >
                  {/* 16:9 Film Still */}
                  <div className="relative aspect-16/9 w-full overflow-hidden bg-surface-muted">
                    <Image
                      src={film.hero_image_url || '/logo.png'}
                      alt={film.title}
                      fill
                      sizes="(max-width: 768px) 100vw, 400px"
                      className={
                        isFallback
                          ? 'object-contain p-8 opacity-85 transition-transform duration-500 group-hover:scale-103'
                          : 'object-cover transition-transform duration-500 group-hover:scale-105'
                      }
                    />

                    {/* Next Screening Date Sticker */}
                    <div className="absolute top-3 left-3 z-20 bg-surface/95 backdrop-blur-sm rounded-xl px-3 py-1.5 shadow-sm flex flex-col items-center justify-center border border-border-warm text-center min-w-13">
                      <span className="text-[10px] font-bold text-ink-muted uppercase tracking-wider leading-none">
                        {month}
                      </span>
                      <span className="text-xl font-black text-ink leading-none my-0.5">
                        {day}
                      </span>
                      <span className="text-[9px] font-semibold text-[#FF4F00] uppercase tracking-wider leading-none">
                        {weekday}
                      </span>
                    </div>
                  </div>

                  {/* Card Body */}
                  <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-3 text-xs font-medium text-ink-muted mb-2">
                        <span className="inline-flex items-center gap-1.5 truncate">
                          <MapPin className="w-3.5 h-3.5 text-[#FF4F00] shrink-0" />
                          <span className="truncate">{film.venue_name}</span>
                        </span>
                        <span className="inline-flex items-center gap-1 shrink-0">
                          <Clock className="w-3.5 h-3.5 text-ink-muted" />
                          <span>{formatTime(matchingPerformances[0].start_date)}</span>
                        </span>
                      </div>

                      <h2 className="font-heading font-bold text-lg text-ink leading-snug group-hover:text-[#FF4F00] transition-colors line-clamp-2">
                        {film.title}
                      </h2>

                      {film.short_description && (
                        <p className="text-ink-body text-xs mt-2 line-clamp-2 leading-relaxed">
                          {film.short_description}
                        </p>
                      )}
                    </div>

                    {/* Showtimes Strip */}
                    <div className="pt-3 border-t border-border-warm/80 space-y-2">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-ink-muted">
                        <Calendar className="w-3.5 h-3.5 text-[#FF4F00]" />
                        <span>
                          {matchingPerformances.length === 1
                            ? '1 voorstelling'
                            : `${matchingPerformances.length} voorstellingen`}
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {visiblePerfs.map((perf, idx) => {
                          const time = formatTime(perf.start_date);
                          const sub = shortenSublocation(perf.venue_sublocation);
                          const label = dateWindow.isSingleDay
                            ? sub
                              ? `${time} · ${sub}`
                              : time
                            : `${formatShortDay(perf.start_date)} · ${time}`;

                          return (
                            <span
                              key={`${perf.start_date}-${idx}`}
                              className={`inline-flex items-center px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                                perf.is_sold_out
                                  ? 'bg-surface-muted border-border-warm text-ink-muted line-through'
                                  : 'bg-surface-subtle border-border-warm text-ink'
                              }`}
                            >
                              {label}
                            </span>
                          );
                        })}
                        {extraCount > 0 && (
                          <span className="inline-flex items-center px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-surface-accent text-ink-body">
                            +{extraCount} meer
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>

          <Pagination
            currentPage={safePage}
            totalPages={totalPages}
            onPageChange={handlePageChange}
            totalItems={filteredFilms.length}
            itemsPerPage={FILMS_PER_PAGE}
            itemLabel="films"
          />
        </>
      ) : (
        <div className="py-20 text-center bg-surface-subtle rounded-3xl border border-border-warm px-4">
          <Film className="w-12 h-12 text-ink-muted/40 mx-auto mb-3" />
          <h3 className="font-heading font-bold text-lg text-ink">
            Geen filmvoorstellingen gevonden met deze filters
          </h3>
          <p className="text-sm text-ink-muted max-w-sm mx-auto mt-1 mb-6">
            Probeer een andere datum of wis je zoekopdracht om het volledige filmaanbod te bekijken.
          </p>
          <Button onClick={resetFilters} variant="primary" size="md">
            Reset alle filters
          </Button>
        </div>
      )}
    </div>
  );
}

