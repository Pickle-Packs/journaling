import type { Brand } from '@pickle-packs/branding';

import {
    match, maybe, type Maybe, none,
} from '@pickle-packs/nads/maybe';
import {
    failure, type IFailure, type Outcome, pipe, success,
} from '@pickle-packs/nads/outcome';
import {
    z, type ZodObject, type ZodSafeParseResult,
} from 'zod';

import {
    applyLineEntry,
    type Entries,
    type EntryType, type ILineEntry, type ISnapshotEntry, type Journal, type JournalId, type LineEntryHandler,
    loadJournal, saveJournal, type SnapshotEntryHandler, type SnapshotEntryInterval,
    // @ts-ignore
} from '../../src';

const counterValueAddedV1EntryType = 'acme.counter-value-added.v1' as EntryType;

const counterValueSchema = z
    .number()
    .int()
    .gte(0)
    .transform((x: number) => x as CounterValue);

const counterValueAddedV1Schema = z.object({ value: counterValueSchema });

const counterJournalSnapshotEntryType = 'acme.counter-journal-snapshot.v1' as EntryType;

const counterJournalSnapshotEntryInterval = 5 as SnapshotEntryInterval;

const initialCounterState: CounterState = {
    average: 0 as CounterValue,
    maximum: 0 as CounterValue,
    minimum: 99999 as CounterValue,
    valueCount: 0,
};

const lineEntryStore: WeakMap<JournalId, Array<ILineEntry>> = new Map();
const snapshotEntryStore: WeakMap<JournalId, Array<ISnapshotEntry<CounterState>>> = new Map();

const lineEntryHandlers: Record<EntryType, LineEntryHandler<CounterState>> = { [counterValueAddedV1EntryType]: handleCounterValueAddedV1 };

const snapshotEntryHandlers: Record<EntryType, SnapshotEntryHandler<CounterState, ISnapshotEntry<CounterState>>> = { [counterJournalSnapshotEntryType]: handleSnapshotV1 };

export type CounterJournal = Brand<Journal<CounterState>, 'CounterJournal'>;

export type CounterState = Readonly<{
    average: CounterValue;
    maximum: CounterValue;
    minimum: CounterValue;
    valueCount: number;
}>;

export type CounterValue = Brand<number, 'CounterValue'>;

interface ICounterValueAddedV1LineEntry extends ILineEntry {
    readonly value: CounterValue;
}

interface IDomainValidationFailure extends IFailure {
    readonly fieldErrors: Record<string, Array<string> | undefined>;
    readonly formErrors: Array<string>;
}

export function actionWithNoHandler(
    journal: CounterJournal, value: CounterValue,
): Outcome<CounterJournal> {
    const lineEntry: ICounterValueAddedV1LineEntry = {
        // @ts-ignore
        entryType: 'something-missing' as EntryType,
        value: value,
    };

    return pipe(
        validate(
            lineEntry,
            counterValueAddedV1Schema,
        ),
        (x) => applyLineEntry<CounterState, CounterJournal, ILineEntry>(
            journal,
            x,
        ),
    );
}

export function addValue(
    journal: CounterJournal, value: CounterValue,
): Outcome<CounterJournal> {
    const lineEntry: ICounterValueAddedV1LineEntry = {
        // @ts-ignore
        entryType: counterValueAddedV1EntryType,
        value: value,
    };

    return pipe(
        validate(
            lineEntry,
            counterValueAddedV1Schema,
        ),
        (x) => applyLineEntry<CounterState, CounterJournal, ILineEntry>(
            journal,
            x,
        ),
    );
}

export async function load(id: JournalId): Promise<Outcome<CounterJournal>> {
    return loadJournal<CounterState, CounterJournal>(
        id,
        initialCounterState,
        lineEntryHandlers,
        snapshotEntryHandlers,
        counterJournalSnapshotEntryInterval,
        loadEntries,
    )
        // @ts-ignore
        .then((x) => x)
        .catch((err: unknown) => failure({
            code: 'COUNTER_JOURNAL_LOAD_FAILURE',
            detail: 'Failed to load the counter journal',
            maybeError: err instanceof Error
                ? maybe(err)
                : maybe(new Error(String(err))),
        }));
}

export async function save(counterJournal: CounterJournal): Promise<Outcome<CounterJournal>> {
    return saveJournal<CounterState, CounterJournal>(
        counterJournal,
        (x: Journal<CounterState>): ISnapshotEntry<CounterState> => ({
            entryNumber: x.effectiveEntryNumber,
            entryType: counterJournalSnapshotEntryType,
            state: x.state,
        }),
        saveEntries,
    )
        // @ts-ignore
        .then((x) => x)
        .catch((err: unknown) => failure({
            code: 'COUNTER_JOURNAL_SAVE_FAILURE',
            detail: 'Failed to save the counter journal',
            maybeError: err instanceof Error
                ? maybe(err)
                : maybe(new Error(String(err))),
        }));
}

function createValidationFailure<T>(zodError: ZodSafeParseResult<T>): IDomainValidationFailure {
    const { fieldErrors, formErrors }
        = zodError?.error
            ? zodError.error.flatten((x) => x.message)
            : {
                fieldErrors: {},
                formErrors: [],
            };

    return {
        code: 'DOMAIN_VALIDATION_FAILURE',
        detail: 'Validation of information passed to the domain failed',
        fieldErrors: fieldErrors,
        formErrors: formErrors,
        maybeError: none,
    };
}

function handleCounterValueAddedV1(
    state: Readonly<CounterState>, lineEntry: Readonly<ILineEntry>,
): CounterState {
    const entry = lineEntry as ICounterValueAddedV1LineEntry;

    return {
        average: Math.round(((state.average * state.valueCount) + entry.value) / (state.valueCount + 1)) as CounterValue,
        maximum: (entry.value > state.maximum
            ? entry.value
            : state.maximum),
        minimum: (entry.value < state.minimum
            ? entry.value
            : state.minimum),
        valueCount: state.valueCount + 1,
    };
}

function handleSnapshotV1(entry: ISnapshotEntry<CounterState>): CounterState {
    return entry.state;
}

async function loadEntries(id: JournalId): Promise<Entries<CounterState>> {
    const maybeSnapshotEntry = maxByEntryNumber(snapshotEntryStore.get(id) ?? []);
    const lineEntries = match(
        maybeSnapshotEntry,
        (snap) => [...(lineEntryStore.get(id) ?? [])].slice(snap.entryNumber),
        () => [...(lineEntryStore.get(id) ?? [])]
    )
    const entries = {
        lineEntries: lineEntries,
        maybeSnapshotEntry: maybeSnapshotEntry,
    };
    return Promise.resolve(entries);
}

function maxByEntryNumber(entries: Array<ISnapshotEntry<CounterState>>): Maybe<ISnapshotEntry<CounterState>> {
    return maybe([...entries].sort((
        first, second,
    ) => second.entryNumber - first.entryNumber)[0]);
}

async function saveEntries(
    id: JournalId, entries: Entries<CounterState>, _: Readonly<CounterState>
): Promise<number> {
    const snapshots: Array<ISnapshotEntry<CounterState>> = match(
        entries.maybeSnapshotEntry,
        (snapshotEntry: ISnapshotEntry<CounterState>) => [
            ...(snapshotEntryStore.get(id) ?? []),
            snapshotEntry,
        ],
        [],
    );

    // eslint-disable-next-line @functional/no-expression-statements
    snapshotEntryStore.set(
        id,
        snapshots,
    );

    // eslint-disable-next-line @functional/no-expression-statements
    lineEntryStore.set(
        id,
        [
            ...(lineEntryStore.get(id) ?? []),
            ...entries.lineEntries,
        ],
    );

    return Promise.resolve(1 + entries.lineEntries.length);
}

function validate<T>(
    lineEntry: T, schema: ZodObject,
): Outcome<T> {
    const parseResult = schema.safeParse(lineEntry);

    return parseResult.success
        ? success(lineEntry)
        : failure(createValidationFailure(parseResult));
}
