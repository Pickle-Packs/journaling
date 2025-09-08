import type { Brand } from '@pickle-packs/branding';

import {
    match, maybe, type Maybe, none, some,
} from '@pickle-packs/nads/maybe';
import {
    failure, type IFailure, type Outcome, pipe, success,
} from '@pickle-packs/nads/outcome';

const lineEntryHandlersSymbol = Symbol('LineEntryHandlers');

export type Entries<TState> = Readonly<{
    lineEntries: Readonly<Array<ILineEntry>>;
    maybeSnapshotEntry: Maybe<ISnapshotEntry<TState>>;
}>;

export type EntryNumber = Brand<number, 'EntryNumber'>;

export type EntryType = Brand<string, 'EntryType'>;

export interface IEntryHandlerNotSpecifiedFailure extends IFailure {
    readonly code: 'ENTRY_HANDLER_NOT_SPECIFIED';
    readonly entryType: EntryType;
}

export interface ILineEntry {
    readonly entryType: EntryType;
}

export interface ISnapshotEntry<TState> {
    readonly entryNumber: EntryNumber;
    readonly entryType: EntryType;
    readonly state: Readonly<TState>;
}

export type Journal<TState> = Readonly<{
    basisEntryNumber: EntryNumber;
    effectiveEntryNumber: EntryNumber;
    id: JournalId;
    lineEntries: Readonly<Array<ILineEntry>>;
    [lineEntryHandlersSymbol]: Readonly<Record<EntryType, LineEntryHandler<TState>>>;
    snapshotEntryInterval: SnapshotEntryInterval;
    state: Readonly<TState>;
}>;

export type JournalId = Brand<string, 'JournalId'>;

export type LineEntryHandler<TState>
    = (initialState: Readonly<TState>, lineEntry: Readonly<ILineEntry>) => Readonly<TState>;

export type LoadEntries<TState>
    = (id: JournalId) => Promise<Entries<TState>>;

export type SaveEntries<TState> = (id: JournalId, entries: Entries<TState>, state: Readonly<TState>) => Promise<number>;

export type SnapshotEntryHandler<TState, TEntry extends ISnapshotEntry<TState>>
    = (snapshotEntry: Readonly<TEntry>) => Readonly<TState>;

export type SnapshotEntryInterval = Brand<number, 'SnapshotEntryInterval'>;

export function applyLineEntry<TState, TJournal extends Journal<TState>, TLineEntry extends ILineEntry>(
    journal: TJournal,
    lineEntry: TLineEntry,
): Readonly<Outcome<TJournal>>;

export function applyLineEntry<TState, TJournal extends Journal<TState>, TLineEntry extends ILineEntry>(
    journal: TJournal,
    lineEntries: Readonly<Array<TLineEntry>>,
): Readonly<Outcome<TJournal>>;

export function applyLineEntry<TState, TJournal extends Journal<TState>>(
    journal: TJournal,
    lineEntries: Readonly<Array<ILineEntry>> | Readonly<ILineEntry>,
): Readonly<Outcome<TJournal>> {
    const entries: Readonly<Array<ILineEntry>> = Array.isArray(lineEntries)
        ? lineEntries
        : [lineEntries];

    return entries.reduce(
        applyLineEntryIfSuccess<TState, TJournal>,
        success(journal),
    );
}

export async function loadJournal<TState, TJournal extends Journal<TState>>(
    id: JournalId,
    initialState: Readonly<TState>,
    lineEntryHandlers: Readonly<Record<EntryType, LineEntryHandler<TState>>>,
    snapshotEntryHandlers: Readonly<Record<EntryType, SnapshotEntryHandler<TState, ISnapshotEntry<TState>>>>,
    snapshotEntryInterval: SnapshotEntryInterval,
    loadEntries: LoadEntries<TState>,
): Promise<Outcome<TJournal>> {
    return loadEntries(id)
        .then(x => createJournalFromEntries<TState, TJournal>(
            id,
            x,
            initialState,
            lineEntryHandlers,
            snapshotEntryHandlers,
            snapshotEntryInterval,
        ))
        .catch(createLoadJournalFailedFailure<TState, TJournal>);
}

export async function saveJournal<TState, TJournal extends Journal<TState>>(
    journal: TJournal,
    createSnapshot: (x: Journal<TState>) => ISnapshotEntry<TState>,
    saveEntries: SaveEntries<TState>,
): Promise<Outcome<TJournal>> {
    const entries: Entries<TState> = {
        lineEntries: journal.lineEntries,
        maybeSnapshotEntry: isSnapshotRequired<TState, TJournal>(journal)
            ? some(createSnapshot(journal))
            : none,
    };

    return saveEntries(
        journal.id,
        entries,
        journal.state,
    )
        .then(() => success({
            ...journal,
            basisEntryNumber: journal.effectiveEntryNumber,
            effectiveEntryNumber: journal.effectiveEntryNumber,
            lineEntries: [],
        } as TJournal))
        .catch(createSaveJournalFailedFailure<TState, TJournal>);
}

function applyLineEntryIfSuccess<TState, TJournal extends Journal<TState>>(
    outcome: Outcome<TJournal>,
    entry: ILineEntry,
): Outcome<TJournal> {
    return pipe(
        outcome,
        resolveLineEntryHandlerAndHandle<TState, TJournal>(entry),
    );
}

function applySnapshotEntry<TState, TJournal extends Journal<TState>, TSnapshotEntry extends ISnapshotEntry<TState>>(
    journal: TJournal,
    snapshotEntry: TSnapshotEntry,
    snapshotEntryHandlers: Readonly<Record<EntryType, SnapshotEntryHandler<TState, ISnapshotEntry<TState>>>>,
): Outcome<TJournal> {
    return pipe(
        getSnapshotEntryHandler(
            snapshotEntryHandlers,
            snapshotEntry.entryType,
        ),
        (x): Outcome<TJournal> => success({
            ...journal,
            basisEntryNumber: snapshotEntry.entryNumber,
            effectiveEntryNumber: snapshotEntry.entryNumber,
            state: x(snapshotEntry),
        } as TJournal),
    );
}

function createEmptyJournal<TState, TJournal extends Journal<TState>>(
    id: JournalId,
    initialState: Readonly<TState>,
    lineEntryHandlers: Readonly<Record<EntryType, LineEntryHandler<TState>>>,
    snapshotEntryInterval: SnapshotEntryInterval,
): Outcome<TJournal> {
    const journal: Journal<TState> = {
        basisEntryNumber: 0 as EntryNumber,
        effectiveEntryNumber: 0 as EntryNumber,
        id: id,
        lineEntries: [],
        [lineEntryHandlersSymbol]: lineEntryHandlers,
        snapshotEntryInterval: snapshotEntryInterval,
        state: initialState,
    };

    return success(journal as TJournal);
}

function createEntryHandlerNotSpecifiedFailure(entryType: EntryType): IEntryHandlerNotSpecifiedFailure {
    return {
        code: 'ENTRY_HANDLER_NOT_SPECIFIED',
        detail: `An entry handler was not specified for content type: ${ entryType }`,
        entryType: entryType,
        maybeError: none,
    };
}

function createJournalFromEntries<TState, TJournal extends Journal<TState>>(
    id: JournalId,
    entries: Entries<TState>,
    initialState: Readonly<TState>,
    lineEntryHandlers: Readonly<Record<EntryType, LineEntryHandler<TState>>>,
    snapshotEntryHandlers: Readonly<Record<EntryType, SnapshotEntryHandler<TState, ISnapshotEntry<TState>>>>,
    snapshotEntryInterval: SnapshotEntryInterval,
): Outcome<TJournal> {
    return pipe(
        createEmptyJournal<TState, TJournal>(
            id,
            initialState,
            lineEntryHandlers,
            snapshotEntryInterval,
        ),
        (x: TJournal): Outcome<TJournal> => match(
            entries.maybeSnapshotEntry,
            (snapshotEntry) => applySnapshotEntry(
                x,
                snapshotEntry,
                snapshotEntryHandlers,
            ),
            success(x),
        ),
        (x: TJournal): Outcome<TJournal> => applyLineEntry<TState, TJournal, ILineEntry>(
            x,
            entries.lineEntries,
        ),
        (x: TJournal): Outcome<TJournal> => {
            return success({
                ...x,
                lineEntries: [],
            } as TJournal);
        },
    );
}

function createLoadJournalFailedFailure<TState, TJournal extends Journal<TState>>(err: unknown): Outcome<TJournal> {
    return failure({
        code: 'LOAD_JOURNAL_FAILURE',
        detail: 'Unable to load journal',
        maybeError: err instanceof Error
            ? maybe(err)
            : maybe(new Error(String(err))),
    });
}

function createSaveJournalFailedFailure<TState, TJournal extends Journal<TState>>(err: unknown): Outcome<TJournal> {
    return failure({
        code: 'SAVE_JOURNAL_FAILURE',
        detail: 'Unable to save journal',
        maybeError: err instanceof Error
            ? maybe(err)
            : maybe(new Error(String(err))),
    });
}

function getLineEntryHandler<TState>(
    journal: Journal<TState>,
    entryType: EntryType,
): Outcome<LineEntryHandler<TState>> {
    return journal[lineEntryHandlersSymbol][entryType]
        ? success(journal[lineEntryHandlersSymbol][entryType])
        : failure(createEntryHandlerNotSpecifiedFailure(entryType));
}

function getSnapshotEntryHandler<TState>(
    snapshotEntryHandlers: Readonly<Record<EntryType, SnapshotEntryHandler<TState, ISnapshotEntry<TState>>>>,
    entryType: EntryType,
): Outcome<SnapshotEntryHandler<TState, ISnapshotEntry<TState>>> {
    return snapshotEntryHandlers[entryType]
        ? success(snapshotEntryHandlers[entryType])
        : failure(createEntryHandlerNotSpecifiedFailure(entryType));
}

function isSnapshotRequired<TState, TJournal extends Journal<TState>>(journal: TJournal): boolean {
    return (journal.effectiveEntryNumber - journal.basisEntryNumber) > journal.snapshotEntryInterval;
}

function resolveLineEntryHandlerAndHandle<TState, TJournal extends Journal<TState>>(entry: ILineEntry): (journal: TJournal) => Outcome<TJournal> {
    return (journal: TJournal): Outcome<TJournal> => {
        return pipe(
            getLineEntryHandler(
                journal,
                entry.entryType,
            ),
            (x) => success({
                ...journal,
                effectiveEntryNumber: (journal.effectiveEntryNumber + 1) as EntryNumber,
                lineEntries: [
                    ...journal.lineEntries,
                    entry,
                ],
                state: x(
                    journal.state,
                    entry,
                ),
            }),
        );
    };
}
