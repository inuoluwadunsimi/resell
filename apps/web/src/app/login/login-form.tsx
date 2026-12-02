'use client';

import {
  OTP_CODE_LENGTH,
  otpRequestSchema,
  type OtpChannel,
  type OtpRequestResponse,
  type OtpVerifyResponse,
} from '@resell/shared';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/field';
import { post } from '@/lib/api/client';
import { ApiError, messageOf } from '@/lib/api/errors';
import { safeNext } from '@/lib/safe-next';

type Step = { name: 'contact' } | { name: 'code'; destination: string; display: string };

const copy = {
  sms: { label: 'Phone number', placeholder: '0803 123 4567', type: 'tel', autoComplete: 'tel' },
  email: {
    label: 'Email address',
    placeholder: 'you@example.com',
    type: 'email',
    autoComplete: 'email',
  },
} as const;

function useCountdown() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (seconds <= 0) return;
    const id = setTimeout(() => setSeconds((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [seconds]);
  return [seconds, setSeconds] as const;
}

export function LoginForm() {
  const router = useRouter();
  const next = safeNext(useSearchParams().get('next'));
  const [channel, setChannel] = useState<OtpChannel>('sms');
  const [contact, setContact] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<Step>({ name: 'contact' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resendIn, setResendIn] = useCountdown();

  async function requestCode(destination: string) {
    const data = await post<OtpRequestResponse>('/auth/otp/request', { channel, destination });
    setResendIn(data.resendAfterSeconds);
  }

  async function onSubmitContact(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const parsed = otpRequestSchema.safeParse({ channel, destination: contact });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check what you entered');
      return;
    }
    setBusy(true);
    try {
      await requestCode(parsed.data.destination);
      setStep({ name: 'code', destination: parsed.data.destination, display: contact.trim() });
      setCode('');
    } catch (err) {
      // Already sent recently: move on to the code step and show the remaining wait.
      if (err instanceof ApiError && err.code === 'otp_cooldown') {
        setResendIn(err.field<number>('retryAfterSeconds') ?? 60);
        setStep({ name: 'code', destination: parsed.data.destination, display: contact.trim() });
      } else {
        setError(messageOf(err));
      }
    } finally {
      setBusy(false);
    }
  }

  async function onSubmitCode(e: FormEvent) {
    e.preventDefault();
    if (step.name !== 'code') return;
    setError(null);
    setBusy(true);
    try {
      const res = await post<OtpVerifyResponse>('/auth/otp/verify', {
        channel,
        destination: step.destination,
        code,
      });
      const target =
        res.isNewUser || !res.user.displayName
          ? `/onboarding?next=${encodeURIComponent(next)}`
          : next;
      router.replace(target);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'otp_invalid') {
        const left = err.field<number>('attemptsRemaining');
        setError(
          left ? `Incorrect code. ${left} attempt${left === 1 ? '' : 's'} left.` : err.message,
        );
      } else {
        setError(messageOf(err));
      }
      setCode('');
      setBusy(false);
    }
  }

  async function onResend() {
    if (step.name !== 'code') return;
    setError(null);
    setBusy(true);
    try {
      await requestCode(step.destination);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'otp_cooldown') {
        setResendIn(err.field<number>('retryAfterSeconds') ?? 60);
      } else {
        setError(messageOf(err));
      }
    } finally {
      setBusy(false);
    }
  }

  if (step.name === 'code') {
    return (
      <form onSubmit={onSubmitCode} className="flex flex-col gap-4" noValidate>
        <p className="text-sm text-zinc-600">
          We sent a {OTP_CODE_LENGTH}-digit code to{' '}
          <span className="font-medium text-zinc-900">{step.display}</span>.
        </p>
        <Field label="Code" error={error}>
          {(id) => (
            <Input
              id={id}
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              maxLength={OTP_CODE_LENGTH}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, OTP_CODE_LENGTH))}
              className="text-center text-2xl tracking-[0.5em]"
              autoFocus
            />
          )}
        </Field>
        <Button type="submit" disabled={busy || code.length !== OTP_CODE_LENGTH}>
          {busy ? 'Checking…' : 'Continue'}
        </Button>
        <div className="flex items-center justify-between text-sm">
          <button
            type="button"
            className="text-zinc-600 underline-offset-4 hover:underline"
            onClick={() => {
              setStep({ name: 'contact' });
              setError(null);
            }}
          >
            Use a different {channel === 'sms' ? 'number' : 'email'}
          </button>
          <button
            type="button"
            className="font-medium text-zinc-900 underline-offset-4 hover:underline disabled:text-zinc-400 disabled:no-underline"
            disabled={busy || resendIn > 0}
            onClick={onResend}
          >
            {resendIn > 0 ? `Resend in ${resendIn}s` : 'Resend code'}
          </button>
        </div>
      </form>
    );
  }

  const c = copy[channel];
  return (
    <form onSubmit={onSubmitContact} className="flex flex-col gap-4" noValidate>
      <div
        role="tablist"
        className="grid grid-cols-2 rounded-lg bg-zinc-100 p-1 text-sm font-medium"
      >
        {(['sms', 'email'] as const).map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={channel === value}
            onClick={() => {
              setChannel(value);
              setContact('');
              setError(null);
            }}
            className={`rounded-md py-2 ${channel === value ? 'bg-white shadow-sm' : 'text-zinc-600'}`}
          >
            {value === 'sms' ? 'Phone' : 'Email'}
          </button>
        ))}
      </div>
      <Field label={c.label} error={error}>
        {(id) => (
          <Input
            id={id}
            type={c.type}
            inputMode={channel === 'sms' ? 'tel' : 'email'}
            autoComplete={c.autoComplete}
            placeholder={c.placeholder}
            value={contact}
            onChange={(e) => setContact(e.target.value)}
            autoFocus
          />
        )}
      </Field>
      <Button type="submit" disabled={busy || !contact.trim()}>
        {busy ? 'Sending…' : 'Send code'}
      </Button>
      <p className="text-center text-xs text-zinc-500">
        New here? The same code creates your account. By continuing you accept our{' '}
        <Link href="/terms" className="underline underline-offset-2">
          terms
        </Link>{' '}
        and{' '}
        <Link href="/privacy" className="underline underline-offset-2">
          privacy policy
        </Link>
        .
      </p>
    </form>
  );
}
