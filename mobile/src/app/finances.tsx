import { useState } from 'react';
import { RefreshControl, Text, View } from 'react-native';

import { addEntry, deleteEntry, listEntries, type FinanceEntry } from '@/api/finances';
import { listProjects, type Project } from '@/api/tasks';
import { Body, Button, Card, Chip, ChipRow, Empty, ErrorBanner, Field, Loading, Row, Screen, SectionHeader } from '@/components/ui';
import { WorkspaceGate } from '@/components/workspace-gate';
import {
  CURRENCY_SYMBOLS,
  currencyForTimeZone,
  ENTRY_LABELS,
  ENTRY_TYPES,
  formatMoney,
  isCurrency,
  parseAmount,
  summarizeEntries,
  type Currency,
  type EntryType,
} from '@/core/finances';
import { isAdmin } from '@/core/members';
import { dateKeyInTimeZone, deviceTimeZone, toDeadlineIso } from '@/core/tasks';
import { canEdit } from '@/core/workspace';
import { confirm } from '@/lib/confirm';
import { space, useColors } from '@/lib/theme';
import { useAction } from '@/lib/use-action';
import { useData } from '@/lib/use-data';
import { useUserId } from '@/providers/auth';
import { useWorkspace } from '@/providers/workspace';

const CURRENCY_KEY = 'sprintroom.currency';

function isDate(value: string): boolean {
  try {
    return /^\d{4}-\d{2}-\d{2}$/.test(value) && Boolean(toDeadlineIso(value));
  } catch {
    return false;
  }
}

function AddEntry({ workspaceId, projects, onAdded }: { workspaceId: string; projects: Project[]; onAdded: () => void }) {
  const userId = useUserId();
  const [type, setType] = useState<EntryType>('expense');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<'workspace' | 'personal'>('workspace');
  const [projectId, setProjectId] = useState<string | null>(null);
  const [date, setDate] = useState(() => dateKeyInTimeZone(new Date(), deviceTimeZone()));
  const { busy, error, setError, run } = useAction();

  const save = async () => {
    const value = parseAmount(amount);
    if (value === null) return setError('Enter an amount like 1500 or 24.99.');
    if (!isDate(date)) return setError('Enter the date as YYYY-MM-DD.');
    const res = await run('add', () =>
      addEntry({ workspaceId, type, amount: value, description, visibility, entryDate: date, projectId, userId }),
    );
    if (res.ok) onAdded();
  };

  return (
    <Card style={{ marginBottom: space.md }}>
      <ErrorBanner message={error} />
      <ChipRow>
        {ENTRY_TYPES.map((t) => (
          <Chip key={t} label={ENTRY_LABELS[t]} selected={type === t} onPress={() => setType(t)} />
        ))}
      </ChipRow>
      <Field label="Amount" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0.00" />
      <Field label="What was it?" value={description} onChangeText={setDescription} maxLength={500} />
      <Field label="Date (YYYY-MM-DD)" value={date} onChangeText={setDate} keyboardType="numbers-and-punctuation" maxLength={10} />
      <ChipRow>
        <Chip label="Workspace" selected={visibility === 'workspace'} onPress={() => setVisibility('workspace')} />
        <Chip label="Personal" selected={visibility === 'personal'} onPress={() => setVisibility('personal')} />
      </ChipRow>
      <Body muted style={{ fontSize: 13 }}>Workspace admins can see both kinds.</Body>
      {projects.length ? (
        <ChipRow>
          <Chip label="No project" selected={projectId === null} onPress={() => setProjectId(null)} />
          {projects.map((p) => (
            <Chip key={p.id} label={p.name} selected={projectId === p.id} onPress={() => setProjectId(p.id)} />
          ))}
        </ChipRow>
      ) : null}
      <Button label="Save entry" onPress={() => void save()} loading={busy !== null} disabled={!amount || !description.trim()} style={{ marginTop: space.md }} />
    </Card>
  );
}

function Finances() {
  const c = useColors();
  const userId = useUserId();
  const { activeWorkspace } = useWorkspace();
  const workspaceId = activeWorkspace!.workspaceId;
  const admin = isAdmin(activeWorkspace!.role);
  const [adding, setAdding] = useState(false);
  const [currency, setCurrency] = useState<Currency>(() => {
    const stored = localStorage.getItem(CURRENCY_KEY);
    return isCurrency(stored) ? stored : currencyForTimeZone(deviceTimeZone());
  });
  const { error: deleteError, run } = useAction();
  const { data, error, refreshing, reload } = useData(
    `finances:${workspaceId}`,
    async () => {
      const [entries, projects] = await Promise.all([listEntries(workspaceId), listProjects(workspaceId)]);
      if (!entries.ok) return entries;
      if (!projects.ok) return projects;
      return { ok: true as const, data: { entries: entries.data, projects: projects.data } };
    },
    [{ table: 'financial_entries', filter: `workspace_id=eq.${workspaceId}` }],
  );

  if (!data) return error ? <Screen edges={[]}><ErrorBanner message={error} /></Screen> : <Loading />;
  const totals = summarizeEntries(data.entries);

  const remove = async (e: FinanceEntry) => {
    if (!(await confirm('Delete entry?', `${e.description}, ${formatMoney(e.amount, currency)}`, 'Delete'))) return;
    if ((await run(e.id, () => deleteEntry(e.id))).ok) void reload();
  };

  return (
    <Screen edges={[]} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} tintColor={c.primary} />}>
      <ErrorBanner message={error ?? deleteError} />
      <Card>
        <Body muted>{admin ? 'Balance' : 'Balance of your entries'}</Body>
        <Text style={{ color: totals.balance < 0 ? c.danger : c.text, fontSize: 32, fontWeight: '700' }}>{formatMoney(totals.balance, currency)}</Text>
        <View style={{ flexDirection: 'row', gap: space.xl, marginTop: space.sm }}>
          <Text style={{ color: c.success }}>In {formatMoney(totals.income, currency)}</Text>
          <Text style={{ color: c.danger }}>Out {formatMoney(totals.expense, currency)}</Text>
        </View>
      </Card>
      <ChipRow>
        {(Object.keys(CURRENCY_SYMBOLS) as Currency[]).map((code) => (
          <Chip
            key={code}
            label={code}
            selected={currency === code}
            onPress={() => {
              localStorage.setItem(CURRENCY_KEY, code);
              setCurrency(code);
            }}
          />
        ))}
      </ChipRow>
      {canEdit(activeWorkspace!.role) ? (
        <Button label={adding ? 'Close' : 'Add entry'} variant={adding ? 'secondary' : 'primary'} onPress={() => setAdding(!adding)} style={{ marginVertical: space.md }} />
      ) : null}
      {adding ? (
        <AddEntry
          workspaceId={workspaceId}
          projects={data.projects}
          onAdded={() => {
            setAdding(false);
            void reload();
          }}
        />
      ) : null}
      <SectionHeader>Entries</SectionHeader>
      {data.entries.length === 0 ? <Empty title="No entries yet" /> : null}
      {data.entries.map((e) => (
        <Row
          key={e.id}
          title={e.description}
          detail={[e.entry_date, e.project_name, e.visibility === 'personal' ? 'Personal' : null].filter(Boolean).join(' · ')}
          onPress={admin || e.created_by === userId ? () => void remove(e) : undefined}
          right={
            <Text style={{ color: e.type === 'income' ? c.success : e.type === 'expense' ? c.danger : c.text, fontWeight: '700' }}>
              {e.type === 'expense' ? '-' : '+'}
              {formatMoney(e.amount, currency)}
            </Text>
          }
        />
      ))}
      {data.entries.length ? <Body muted>Tap an entry to delete it.</Body> : null}
    </Screen>
  );
}

export default function FinancesScreen() {
  return (
    <WorkspaceGate>
      <Finances />
    </WorkspaceGate>
  );
}
