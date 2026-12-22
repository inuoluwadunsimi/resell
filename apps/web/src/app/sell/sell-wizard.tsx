'use client';

import type { EventDto, SellerListingDto } from '@resell/shared';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ButtonLink, buttonClass } from '@/components/ui/button';
import { FormError } from '@/components/ui/field';
import { Notice } from '@/components/ui/notice';
import { api } from '@/lib/api/client';
import { messageOf } from '@/lib/api/errors';
import { EventPicker } from './event-picker';
import { ListingForm } from './listing-form';
import { TicketUploader } from './ticket-uploader';

type Step =
  | { name: 'loading' }
  | { name: 'event' }
  | { name: 'details'; event: EventDto; listing?: SellerListingDto }
  | { name: 'tickets'; listing: SellerListingDto }
  | { name: 'done'; listing: SellerListingDto };

const steps = ['Event', 'Details', 'Tickets'] as const;

export function SellWizard() {
  const params = useSearchParams();
  const router = useRouter();
  const [step, setStep] = useState<Step>({ name: 'loading' });
  const [error, setError] = useState<string | null>(null);

  // Resume a draft (?listing=) or preselect an event (?event=).
  useEffect(() => {
    const listingId = params.get('listing');
    const eventId = params.get('event');
    (async () => {
      try {
        if (listingId) {
          const listing = await api<SellerListingDto>(`/listings/${listingId}`);
          if (!('tickets' in listing)) throw new Error('not yours');
          setStep(
            listing.status === 'draft' ? { name: 'tickets', listing } : { name: 'done', listing },
          );
          return;
        }
        if (eventId) {
          const { items } = await api<{ items: (EventDto & { id: string })[] }>(
            `/events/lookup?limit=50`,
          );
          const event = items.find((e) => e.id === eventId);
          if (event) {
            setStep({ name: 'details', event });
            return;
          }
        }
      } catch (err) {
        setError(messageOf(err));
      }
      setStep({ name: 'event' });
    })();
  }, [params]);

  const setListing = (listing: SellerListingDto) => {
    router.replace(`/sell?listing=${listing.id}`, { scroll: false });
    setStep({ name: 'tickets', listing });
  };

  const index = step.name === 'event' ? 0 : step.name === 'details' ? 1 : 2;

  return (
    <div className="flex flex-col gap-6">
      {step.name !== 'done' && step.name !== 'loading' ? (
        <ol className="flex gap-2 text-xs leading-4 font-semibold tracking-[0.06em] uppercase">
          {steps.map((label, i) => (
            <li
              key={label}
              className={`flex-1 border-t-2 pt-2 ${i <= index ? 'border-pulse text-ink' : 'border-line text-ink-muted'}`}
            >
              {i + 1}. {label}
            </li>
          ))}
        </ol>
      ) : null}
      <FormError message={error} />

      {step.name === 'loading' ? (
        <div className="h-40 animate-pulse rounded-xl bg-surface-raised" />
      ) : null}
      {step.name === 'event' ? (
        <EventPicker onPick={(event) => setStep({ name: 'details', event })} />
      ) : null}
      {step.name === 'details' ? (
        <ListingForm
          event={step.event}
          existing={step.listing}
          onSaved={setListing}
          onChangeEvent={() => setStep({ name: 'event' })}
        />
      ) : null}
      {step.name === 'tickets' ? (
        <TicketUploader
          listing={step.listing}
          onChange={(listing) => setStep({ name: 'tickets', listing })}
          onPublished={(listing) => setStep({ name: 'done', listing })}
          onEdit={() =>
            setStep({ name: 'details', event: step.listing.event, listing: step.listing })
          }
        />
      ) : null}
      {step.name === 'done' ? (
        <div className="flex flex-col gap-4">
          <Notice
            tone={step.listing.status === 'active' ? 'success' : 'info'}
            title={
              step.listing.status === 'active'
                ? 'Your listing is live.'
                : `This listing is ${step.listing.status}.`
            }
          >
            {step.listing.status === 'active'
              ? 'Buyers can see it now. We’ll email you when it sells.'
              : null}
          </Notice>
          <div className="flex flex-wrap gap-2">
            <ButtonLink href={`/listings/${step.listing.id}`}>View listing</ButtonLink>
            <ButtonLink href="/account/listings" variant="secondary">
              My listings
            </ButtonLink>
            <Link
              href="/sell"
              className={buttonClass({ variant: 'ghost' })}
              onClick={() => setStep({ name: 'event' })}
            >
              Sell another
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}
