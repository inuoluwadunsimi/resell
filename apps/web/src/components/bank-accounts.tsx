'use client';

import {
  MAX_BANK_ACCOUNTS,
  resolveBankAccountSchema,
  type Bank,
  type BankAccountDto,
  type ResolvedBankAccount,
} from '@resell/shared';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Field, FormError, Input, Select } from '@/components/ui/field';
import { api, del, post } from '@/lib/api/client';
import { messageOf } from '@/lib/api/errors';

export function BankAccounts() {
  const [accounts, setAccounts] = useState<BankAccountDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setAccounts(await api<BankAccountDto[]>('/me/bank-accounts'));
    } catch (err) {
      setError(messageOf(err));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(id: string, action: () => Promise<unknown>) {
    setError(null);
    setBusyId(id);
    try {
      await action();
      await load();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusyId(null);
    }
  }

  if (!accounts) {
    return error ? (
      <FormError message={error} />
    ) : (
      <div className="h-24 animate-pulse rounded-xl bg-zinc-50" />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <FormError message={error} />
      {accounts.length === 0 && !adding ? (
        <p className="text-sm text-zinc-600">Add the account you want sale proceeds paid into.</p>
      ) : null}
      <ul className="flex flex-col gap-2">
        {accounts.map((a) => (
          <li
            key={a.id}
            className="flex flex-col gap-2 rounded-xl border border-zinc-200 p-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0">
              <p className="truncate font-medium">
                {a.accountName}
                {a.isDefault ? (
                  <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800">
                    Default
                  </span>
                ) : null}
              </p>
              <p className="text-sm text-zinc-600">
                {a.bankName} · {a.accountNumber}
              </p>
            </div>
            <div className="flex gap-1">
              {!a.isDefault ? (
                <Button
                  variant="ghost"
                  className="h-9"
                  disabled={busyId !== null}
                  onClick={() => act(a.id, () => post(`/me/bank-accounts/${a.id}/default`))}
                >
                  Make default
                </Button>
              ) : null}
              <Button
                variant="danger"
                className="h-9"
                disabled={busyId !== null}
                onClick={() => {
                  if (confirm(`Remove ${a.bankName} ${a.accountNumber}?`)) {
                    void act(a.id, () => del(`/me/bank-accounts/${a.id}`));
                  }
                }}
              >
                Remove
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {adding ? (
        <AddBankAccount
          onCancel={() => setAdding(false)}
          onAdded={async () => {
            setAdding(false);
            await load();
          }}
        />
      ) : accounts.length < MAX_BANK_ACCOUNTS ? (
        <Button variant="secondary" className="self-start" onClick={() => setAdding(true)}>
          Add bank account
        </Button>
      ) : (
        <p className="text-sm text-zinc-500">You can save up to {MAX_BANK_ACCOUNTS} accounts.</p>
      )}
    </div>
  );
}

function AddBankAccount({
  onAdded,
  onCancel,
}: {
  onAdded: () => Promise<void>;
  onCancel: () => void;
}) {
  const [banks, setBanks] = useState<Bank[] | null>(null);
  const [bankCode, setBankCode] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [resolved, setResolved] = useState<ResolvedBankAccount | null>(null);
  const [resolving, setResolving] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Bank[]>('/banks').then(setBanks, (err: unknown) => setError(messageOf(err)));
  }, []);

  // Look the name up as soon as both fields are complete.
  useEffect(() => {
    setResolved(null);
    const parsed = resolveBankAccountSchema.safeParse({ bankCode, accountNumber });
    if (!parsed.success) return;
    let cancelled = false;
    setResolving(true);
    setError(null);
    post<ResolvedBankAccount>('/me/bank-accounts/resolve', parsed.data)
      .then((r) => !cancelled && setResolved(r))
      .catch((err: unknown) => !cancelled && setError(messageOf(err)))
      .finally(() => !cancelled && setResolving(false));
    return () => {
      cancelled = true;
    };
  }, [bankCode, accountNumber]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!resolved) return;
    setSaving(true);
    setError(null);
    try {
      await post('/me/bank-accounts', { bankCode, accountNumber });
      await onAdded();
    } catch (err) {
      setError(messageOf(err));
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={onSubmit}
      className="flex flex-col gap-4 rounded-xl border border-zinc-200 p-4"
      noValidate
    >
      <Field label="Bank">
        {(id) => (
          <Select
            id={id}
            value={bankCode}
            onChange={(e) => setBankCode(e.target.value)}
            disabled={!banks}
          >
            <option value="">{banks ? 'Select your bank' : 'Loading banks…'}</option>
            {banks?.map((b) => (
              <option key={b.code} value={b.code}>
                {b.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label="Account number" hint="10-digit NUBAN">
        {(id) => (
          <Input
            id={id}
            inputMode="numeric"
            maxLength={10}
            value={accountNumber}
            onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, '').slice(0, 10))}
          />
        )}
      </Field>
      <div aria-live="polite" className="min-h-6 text-sm">
        {resolving ? (
          <span className="text-zinc-500">Checking account…</span>
        ) : resolved ? (
          <span className="font-medium text-emerald-800">✓ {resolved.accountName}</span>
        ) : null}
      </div>
      <FormError message={error} />
      <div className="flex gap-2">
        <Button type="submit" disabled={!resolved || saving}>
          {saving ? 'Saving…' : 'Save account'}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
