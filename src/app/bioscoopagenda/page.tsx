import React from 'react';
import { getEvents } from '@/lib/supabase/api';
import { BioscoopAgendaClient } from '@/components/agenda/BioscoopAgendaClient';
import { ButtonLink } from '@/components/ui/Button';
import { Calendar, MapPin } from 'lucide-react';

export const metadata = {
  title: 'Bioscoopagenda Arnhem | Films & Voorstellingen in Focus Filmtheater',
  description:
    'Bekijk alle films, specials en aanvangstijden in Focus Filmtheater Arnhem. Filter op vandaag, morgen, dit weekend of een specifieke datum.',
};

export const revalidate = 900;

interface BioscoopAgendaPageProps {
  searchParams: Promise<{ filter?: string; page?: string }>;
}

export default async function BioscoopAgendaPage({ searchParams }: BioscoopAgendaPageProps) {
  const resolvedParams = await searchParams;
  const films = await getEvents({ onlyCinema: true, throwOnError: true });
  const parsedPage = Number(resolvedParams.page);
  const defaultPage = Number.isInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      {/* Editorial Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-4 border-b border-border-warm">
        <div>
          <h1 className="font-heading font-black text-3xl sm:text-5xl text-ink tracking-tight">
            Bioscoopagenda <span className="text-[#FF4F00]">Arnhem</span>
          </h1>
          <p className="text-ink-body text-base sm:text-lg mt-2 max-w-2xl leading-relaxed">
            Het actuele filmaanbod, specials en voorverkoop van Focus Filmtheater Arnhem, overzichtelijk per dag en aanvangstijd.
          </p>
        </div>

        <div className="shrink-0 flex flex-wrap items-center gap-3">
          <ButtonLink href="/locatie/focus-filmtheater" variant="secondary" size="md">
            <MapPin className="w-4 h-4 text-[#FF4F00]" />
            <span>Focus Filmtheater</span>
          </ButtonLink>
          <ButtonLink href="/agenda" variant="secondary" size="md">
            <Calendar className="w-4 h-4 text-[#FF4F00]" />
            <span>Uitagenda</span>
          </ButtonLink>
        </div>
      </div>

      {/* Interactive Film & Showtime Filter View */}
      <BioscoopAgendaClient
        initialFilms={films}
        defaultFilter={resolvedParams.filter || 'all'}
        defaultPage={defaultPage}
      />
    </div>
  );
}

