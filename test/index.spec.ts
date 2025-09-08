import { describe, expect, it } from 'vitest';
// @ts-ignore
import {type IEntryHandlerNotSpecifiedFailure, JournalId} from "../src";
import {
    actionWithNoHandler,
    addValue,
    CounterJournal,
    CounterValue,
    load,
    save
    // @ts-ignore
} from "./CounterJournal/counterJournal";
import {match, type Outcome, pipe, success} from "@pickle-packs/nads/outcome";
import {none} from "@pickle-packs/nads/maybe";

describe('Journal', () => {
    describe('applyLineEntry', () => {
        describe('when handler exists', () => {
            it('should apply line entry', async () => {
                const journalId = 'lmn' as JournalId;
                const counterValue: CounterValue = 12 as CounterValue;
                const loadOutcome: Outcome<CounterJournal> = await load(journalId);

                const addOutcome: Outcome<CounterJournal> = pipe(
                    loadOutcome,
                    (x) => addValue(x, counterValue)
                );

                const updatedJournal = match(addOutcome, x => x, () => undefined);
                expect(updatedJournal).toBeDefined();
                expect(updatedJournal.id).toBe(journalId);
                expect(updatedJournal.basisEntryNumber).toBe(0);
                expect(updatedJournal.effectiveEntryNumber).toBe(1);
                expect(updatedJournal.state.valueCount).toBe(1);
                expect(updatedJournal.state.average).toBe(counterValue);
                expect(updatedJournal.state.minimum).toBe(counterValue);
                expect(updatedJournal.state.maximum).toBe(counterValue);
                expect(updatedJournal.lineEntries.length).toBe(1);
            });
        });
        describe('when handler does not exist', () => {
            it('should fail to apply line entry', async () => {
                const journalId = 'abc' as JournalId;
                const counterValue: CounterValue = 12 as CounterValue;
                const loadOutcome: Outcome<CounterJournal> = await load(journalId);

                const addOutcome: Outcome<CounterJournal> = pipe(
                    loadOutcome,
                    (x) => actionWithNoHandler(x, counterValue)
                );

                const outcome: IEntryHandlerNotSpecifiedFailure = match(addOutcome, x => x, f => f);
                expect(outcome).toBeDefined();
                expect(outcome.code).toBe('ENTRY_HANDLER_NOT_SPECIFIED');
                expect(outcome.detail.startsWith('An entry handler was not specified for content type')).toBe(true);
                expect(outcome.maybeError).toBe(none);
                expect(outcome.entryType).toBeDefined();
            });
        });
    });

    describe('loadJournal', () => {
        describe('when no entries found', () => {
            it('should return empty journal', async () => {
                const journalId = 'hij' as JournalId;
                const loadOutcome: Outcome<CounterJournal> = await load(journalId);

                const out = match(
                    loadOutcome,
                    (journal: CounterJournal) => {
                        expect(journal).toBeDefined();
                        expect(journal.id).toBe(journalId);
                        expect(journal.basisEntryNumber).toBe(0);
                        expect(journal.effectiveEntryNumber).toBe(0);
                        expect(journal.lineEntries.length).toBe(0);
                        expect(journal.snapshotEntryInterval).toBeGreaterThan(0);
                        expect(journal.state.valueCount).toBe(0);
                        expect(journal.state.average).toBe(0);
                        expect(journal.state.minimum).toBeGreaterThan(0);
                        expect(journal.state.maximum).toBe(0);
                        return 1;
                    },
                    () => {
                        return 0;
                    }
                );

                expect(out).toBe(1);
            });
        });
        describe('when entries are found', () => {
           describe('and when there is no snapshot', () => {
              it('should load from entries only', async () => {

              });
           });
           describe('and when there is a snapshot', () => {
               it('should load from a snapshot', async () => {

               });
           });
        });
    });
    describe('saveJournal', () => {
        describe('when a snapshot is not required', () => {
           it('should save without a snapshot', async () => {
               const journalId = 'efg' as JournalId;
               const counterValue: CounterValue = 12 as CounterValue;
               const loadOutcome: Outcome<CounterJournal> = await load(journalId);
               const interval = match(loadOutcome, x => x.snapshotEntryInterval, () => {throw new Error()});
               const iterations = interval - 1;

               // Interval is set to 5 for CounterJournal
               const incrementedOutcome: Outcome<CounterJournal> = pipe(
                   loadOutcome,
                   addValueEntry(counterValue, iterations)
               );
               const incrementedJournal: CounterJournal = match(incrementedOutcome, x => x, () => {throw new Error()});
               await save(incrementedJournal);

               const reloadOutcome: Outcome<CounterJournal> = await load(journalId);
               const reloadedJournal = match(reloadOutcome, x => x, () => undefined);
               expect(reloadedJournal).toBeDefined();
               expect(reloadedJournal.id).toBe(journalId);
               expect(reloadedJournal.basisEntryNumber).toBe(0);
               expect(reloadedJournal.effectiveEntryNumber).toBe(iterations);
               expect(reloadedJournal.state.valueCount).toBe(iterations);
               expect(reloadedJournal.state.average).toBe(counterValue);
               expect(reloadedJournal.state.minimum).toBe(counterValue);
               expect(reloadedJournal.state.maximum).toBe(counterValue);
               expect(reloadedJournal.lineEntries.length).toBe(0);

               function addValueEntry(value: CounterValue, iterations: number) {
                   return (journal: CounterJournal): Outcome<CounterJournal> => {
                       const vals = Array.from({ length: iterations }, () => value);
                       return vals.reduce(
                           (previous, cntValue) => {
                               return pipe(previous, j => addValue(j, cntValue));
                           }
                           ,
                           success(journal)
                       );
                   }

               }
           });
        });
        describe('when a snapshot is required', () => {
            it('should save with a snapshot', async () => {
                const journalId = 'abc' as JournalId;
                const counterValue: CounterValue = 12 as CounterValue;
                const loadOutcome: Outcome<CounterJournal> = await load(journalId);
                const interval = match(loadOutcome, x => x.snapshotEntryInterval, () => {throw new Error()});
                const iterations = interval + 1;

                // Interval is set to 5 for CounterJournal
                const incrementedOutcome: Outcome<CounterJournal> = pipe(
                    loadOutcome,
                    addValueEntry(counterValue, iterations)
                );
                const incrementedJournal: CounterJournal = match(incrementedOutcome, x => x, () => {throw new Error()});
                await save(incrementedJournal);

                const reloadOutcome: Outcome<CounterJournal> = await load(journalId);
                const reloadedJournal = match(reloadOutcome, x => x, () => undefined);
                expect(reloadedJournal).toBeDefined();
                expect(reloadedJournal.id).toBe(journalId);
                expect(reloadedJournal.basisEntryNumber).toBe(iterations);
                expect(reloadedJournal.effectiveEntryNumber).toBe(iterations);
                expect(reloadedJournal.state.valueCount).toBe(iterations);
                expect(reloadedJournal.state.average).toBe(counterValue);
                expect(reloadedJournal.state.minimum).toBe(counterValue);
                expect(reloadedJournal.state.maximum).toBe(counterValue);
                expect(reloadedJournal.lineEntries.length).toBe(0);

                function addValueEntry(value: CounterValue, iterations: number) {
                    return (journal: CounterJournal): Outcome<CounterJournal> => {
                        const vals = Array.from({ length: iterations }, () => value);
                        return vals.reduce(
                            (previous, cntValue) => {
                                return pipe(previous, j => addValue(j, cntValue));
                            }
                            ,
                            success(journal)
                        );
                    }

                }
            });
        });
    });
});
