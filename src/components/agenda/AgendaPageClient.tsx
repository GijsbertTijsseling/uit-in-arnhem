'use client';

import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AgendaItem } from '@/types';
import { EventCard } from '@/components/agenda/EventCard';
import { DateFilterStrip } from '@/components/agenda/DateFilterStrip';
import { Pagination } from '@/components/common/Pagination';
import { Button } from '@/components/ui/Button';
import { EVENT_CATEGORIES } from '@/data/mockData';
import { Search, Calendar, X } from 'lucide-react';

const EVENTS_PER_PAGE = 24;

interface AgendaPageClientProps {
  initialEvents: AgendaItem[];
  defaultCategory?: string;
  defaultFilter?: string;
  defaultPage?: number;
}

export function AgendaPageClient({
  initialEvents,
  defaultCategory = 'all',
  defaultFilter = 'all',
  defaultPage = 1,
}: AgendaPageClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const urlCategory = searchParams.get('category') || defaultCategory;
  const urlFilter = searchParams.get('filter') || defaultFilter;
  const parsedUrlPage = Number(searchParams.get('page'));
  const urlPage = Number.isInteger(parsedUrlPage) && parsedUrlPage > 0 ? parsedUrlPage : defaultPage;

  const normalizeFilter = (filter: string) => {
    if (filter === 'vandaag') return 'today';
    if (filter === 'morgen') return 'tomorrow';
    return filter;
  };

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState(urlCategory);
  const [selectedDateFilter, setSelectedDateFilter] = useState(() => normalizeFilter(urlFilter));
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [priceFilter, setPriceFilter] = useState<'all' | 'free' | 'paid'>('all');
  const [currentPage, setCurrentPage] = useState(urlPage);
  const resultsTopRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (urlCategory.toLowerCase() === 'film') {
      router.replace('/bioscoopagenda');
      return;
    }
    setSelectedCategory(urlCategory);
    setSelectedDateFilter(normalizeFilter(urlFilter));
    setCurrentPage(urlPage);
  }, [urlCategory, urlFilter, urlPage, router]);

  const filteredEvents = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const endOfTomorrow = new Date(tomorrow);
    endOfTomorrow.setHours(23, 59, 59, 999);

    const dayOfWeek = today.getDay(); // 0 is Sunday, 5 is Friday, 6 is Saturday
    const friday = new Date(today);
    const sunday = new Date(today);

    if (dayOfWeek === 6 || dayOfWeek === 0) {
      friday.setHours(0, 0, 0, 0);
      sunday.setDate(today.getDate() + (dayOfWeek === 0 ? 0 : 1));
      sunday.setHours(23, 59, 59, 999);
    } else {
      const fridayDiff = 5 - dayOfWeek;
      friday.setDate(today.getDate() + fridayDiff);
      friday.setHours(17, 0, 0, 0);
      sunday.setDate(friday.getDate() + 2);
      sunday.setHours(23, 59, 59, 999);
    }

    const nextWeek = new Date(today);
    nextWeek.setDate(nextWeek.getDate() + 7);

    return initialEvents.filter((item) => {
      // 1. Category filter
      if (selectedCategory !== 'all' && item.category !== selectedCategory) {
        return false;
      }

      // 2. Price filter
      if (priceFilter === 'free' && item.price_type !== 'free' && item.price_from !== 0) {
        return false;
      }
      if (priceFilter === 'paid' && (item.price_type === 'free' || item.price_from === 0)) {
        return false;
      }

      // 3. Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesTitle = item.title.toLowerCase().includes(q);
        const matchesDesc = item.short_description?.toLowerCase().includes(q) || false;
        const matchesVenue = item.venue_name?.toLowerCase().includes(q) || false;
        if (!matchesTitle && !matchesDesc && !matchesVenue) return false;
      }

      // 4. Date filter: must be current or in the future
      const eDate = new Date(item.start_date);
      if (isNaN(eDate.getTime())) return true;
      const eEndDate = item.end_date ? new Date(item.end_date) : eDate;

      // Base filter: hide events that have already ended before today
      if (eEndDate < today && eDate < today) {
        return false;
      }

      if (selectedDateFilter === 'today') {
        const endOfToday = new Date(today);
        endOfToday.setHours(23, 59, 59, 999);
        return (eDate >= today && eDate <= endOfToday) || (eDate <= today && eEndDate >= today);
      }
      if (selectedDateFilter === 'tomorrow') {
        return (eDate >= tomorrow && eDate <= endOfTomorrow) || (eDate <= tomorrow && eEndDate >= tomorrow);
      }
      if (selectedDateFilter === 'weekend') {
        return (eDate >= friday && eDate <= sunday) || (eDate <= sunday && eEndDate >= friday);
      }
      if (selectedDateFilter === 'this_week') {
        return (eDate >= today && eDate <= nextWeek) || (eDate <= nextWeek && eEndDate >= today);
      }
      if (selectedDateFilter === 'next_week') {
        const endOfNextWeek = new Date(nextWeek);
        endOfNextWeek.setDate(endOfNextWeek.getDate() + 7);
        return eDate > nextWeek && eDate <= endOfNextWeek;
      }
      if (selectedDateFilter === 'custom') {
        if (!customStartDate && !customEndDate) return true;

        const startBoundary = customStartDate ? new Date(customStartDate + 'T00:00:00') : null;
        const endBoundary = customEndDate ? new Date(customEndDate + 'T23:59:59.999') : null;

        if (startBoundary && endBoundary) {
          return eDate <= endBoundary && eEndDate >= startBoundary;
        } else if (startBoundary) {
          return eEndDate >= startBoundary;
        } else if (endBoundary) {
          return eDate <= endBoundary;
        }
        return true;
      }

      return true;
    });
  }, [initialEvents, selectedCategory, selectedDateFilter, customStartDate, customEndDate, priceFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredEvents.length / EVENTS_PER_PAGE));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);

  const paginatedEvents = useMemo(() => {
    const startIndex = (safePage - 1) * EVENTS_PER_PAGE;
    return filteredEvents.slice(startIndex, startIndex + EVENTS_PER_PAGE);
  }, [filteredEvents, safePage]);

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
    setSelectedCategory('all');
    setSelectedDateFilter('all');
    setPriceFilter('all');
    setSearchQuery('');
    setCustomStartDate('');
    setCustomEndDate('');
    setCurrentPage(1);
  };

  return (
    <div className="space-y-8">
      {/* Search & Main Filter Controls */}
      <div className="bg-white rounded-3xl p-6 border border-zinc-200/90 shadow-sm space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
          {/* Search bar */}
          <div className="md:col-span-8 relative">
            <Search className="w-5 h-5 text-zinc-400 absolute left-4 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
              placeholder="Zoek op titel, podium (bijv. Luxor, Musis) of genre..."
              className="w-full pl-12 pr-10 py-3.5 bg-zinc-50 border border-zinc-200 rounded-2xl text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[#FF4F00] focus:bg-white transition-all"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Wis zoekopdracht"
                onClick={() => {
                  setSearchQuery('');
                  setCurrentPage(1);
                }}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Price Selector */}
          <div className="md:col-span-4 flex items-center bg-zinc-100 p-1 rounded-2xl">
            <button
              onClick={() => {
                setPriceFilter('all');
                setCurrentPage(1);
              }}
              type="button"
              className={`flex-1 py-2.5 text-xs font-bold rounded-xl transition-all cursor-pointer ${priceFilter === 'all'
                ? 'bg-zinc-900 text-white shadow-xs'
                : 'text-zinc-600 hover:text-zinc-900'
                }`}
            >
              Alles
            </button>
            <button
              onClick={() => {
                setPriceFilter('free');
                setCurrentPage(1);
              }}
              type="button"
              className={`flex-1 py-2.5 text-xs font-bold rounded-xl transition-all cursor-pointer ${priceFilter === 'free'
                ? 'bg-zinc-900 text-white shadow-xs'
                : 'text-zinc-600 hover:text-zinc-900'
                }`}
            >
              Gratis
            </button>
            <button
              onClick={() => {
                setPriceFilter('paid');
                setCurrentPage(1);
              }}
              type="button"
              className={`flex-1 py-2.5 text-xs font-bold rounded-xl transition-all cursor-pointer ${priceFilter === 'paid'
                ? 'bg-zinc-900 text-white shadow-xs'
                : 'text-zinc-600 hover:text-zinc-900'
                }`}
            >
              Tickets
            </button>
          </div>
        </div>

        {/* Date Filter Strip */}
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

        {/* Category Pills (film has its own dedicated Bioscoopagenda) */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pt-2">
          {EVENT_CATEGORIES.filter((cat) => cat.id !== 'film').map((cat) => {
            const active = selectedCategory === cat.id;
            return (
              <button
                key={cat.id}
                onClick={() => {
                  setSelectedCategory(cat.id);
                  setCurrentPage(1);
                }}
                type="button"
                className={`px-4 py-2 rounded-full text-xs font-semibold whitespace-nowrap border transition-all cursor-pointer ${active
                  ? 'bg-zinc-900 border-zinc-900 text-white shadow-xs'
                  : 'bg-zinc-50 border-zinc-200 text-zinc-700 hover:bg-zinc-100'
                  }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Results Header */}
      <div ref={resultsTopRef} className="scroll-mt-24 flex items-center justify-between">
        <p className="text-sm font-semibold text-zinc-500">
          {filteredEvents.length}{' '}
          {filteredEvents.length === 1 ? 'evenement gevonden' : 'evenementen gevonden'}
          {totalPages > 1 && (
            <span className="text-zinc-400 font-medium">
              {' '}· Pagina {safePage} van {totalPages}
            </span>
          )}
        </p>

        {(selectedCategory !== 'all' || selectedDateFilter !== 'all' || priceFilter !== 'all' || searchQuery || customStartDate || customEndDate) && (
          <button
            onClick={resetFilters}
            type="button"
            className="text-xs font-bold text-[#FF4F00] hover:underline cursor-pointer"
          >
            Filters wissen
          </button>
        )}
      </div>

      {/* Events Grid */}
      {filteredEvents.length > 0 ? (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {paginatedEvents.map((event) => (
              <EventCard key={event.id} event={event} />
            ))}
          </div>

          <Pagination
            currentPage={safePage}
            totalPages={totalPages}
            onPageChange={handlePageChange}
            totalItems={filteredEvents.length}
            itemsPerPage={EVENTS_PER_PAGE}
            itemLabel="evenementen"
          />
        </>
      ) : (
        <div className="py-20 text-center bg-zinc-50 rounded-3xl border border-zinc-200 px-4">
          <Calendar className="w-12 h-12 text-zinc-300 mx-auto mb-3" />
          <h3 className="font-heading font-bold text-lg text-zinc-800">
            Geen evenementen gevonden met deze filters
          </h3>
          <p className="text-sm text-zinc-500 max-w-sm mx-auto mt-1 mb-6">
            Probeer een andere datum of reset de categorie en zoekterm.
          </p>
          <Button onClick={resetFilters} variant="primary" size="md">
            Reset alle filters
          </Button>
        </div>
      )}
    </div>
  );
}
