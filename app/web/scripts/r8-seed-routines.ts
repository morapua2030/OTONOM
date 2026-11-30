// R8 (owner 2026-11-30) data step for the simulator routines, run by the owner DB script after the R8 migration.
// - fills `steps` and `requires` of a routine ONLY where its steps are still empty (the built-in table,
//   lib/simulator/steps.ts), so anything already edited in the admin is kept;
// - updates the guests and travel triggers ONLY where the stored text still equals the old text;
// - keeps actionsAr / actionsEn exactly as they are (a rollback to R7 reads them).
// It updates the published document through Payload (a new published version, like the content seed), without the
// review workflow or audit rows (systemSeed). Idempotent: a second run changes nothing. No personal data, no secrets.
// Usage: tsx scripts/r8-seed-routines.ts [--dry-run]   (prints one JSON line)
import { getPayload } from 'payload';
import config from '../src/payload.config.ts';
import { SEED_REQUIRES, SEED_STEPS } from '../src/lib/simulator/steps.ts';
import { RORDER, type RoutineId } from '../src/lib/simulator/rules.ts';

const dryRun = process.argv.includes('--dry-run');
/** Old stored trigger → owner's new text (R8 B2). */
export const TRIGGER_UPDATES: Partial<Record<RoutineId, { ar: [string, string]; en: [string, string] }>> = {
  guests: { ar: ['أمر واحد', '«Alexa، وضع الضيوف»'], en: ['One command', '“Alexa, guest mode”'] },
  travel: { ar: ['بالليل، بمواعيد', 'بالليل، في مواعيد بتحددها'], en: ['In the evening, on a schedule', 'In the evening, at times you choose'] },
};

async function main() {
  const payload = await getPayload({ config });
  const report: Record<string, string[]> = {};
  const { docs } = await payload.find({ collection: 'sim-routines' as never, draft: false, overrideAccess: true, depth: 0, limit: 50, pagination: false } as never) as unknown as { docs: Array<Record<string, unknown>> };
  for (const doc of docs) {
    const id = doc.routineId as RoutineId;
    if (!(RORDER as readonly string[]).includes(id)) continue;
    const patch: Record<string, unknown> = {};
    const did: string[] = [];
    if (!Array.isArray(doc.steps) || doc.steps.length === 0) {
      patch.steps = SEED_STEPS[id].map((s) => ({ textAr: s.ar, textEn: s.en, device: s.device, room: s.room }));
      patch.requires = SEED_REQUIRES[id];
      did.push(`steps:${SEED_STEPS[id].length}`, `requires:${SEED_REQUIRES[id]}`);
    }
    const t = TRIGGER_UPDATES[id];
    if (t && doc.triggerAr === t.ar[0]) { patch.triggerAr = t.ar[1]; did.push('triggerAr'); }
    if (t && doc.triggerEn === t.en[0]) { patch.triggerEn = t.en[1]; did.push('triggerEn'); }
    // a routine with unpublished admin edits is reported, not overwritten
    const latest = (await payload.findByID({ collection: 'sim-routines' as never, id: doc.id, draft: true, overrideAccess: true, depth: 0 } as never)) as unknown as Record<string, unknown> | null;
    if (did.length && latest?._status === 'draft') { report[id] = ['SKIPPED: has an unpublished draft']; continue; }
    report[id] = did.length ? did : ['kept'];
    if (!did.length || dryRun) continue;
    await payload.update({ collection: 'sim-routines' as never, id: doc.id, data: { ...patch, _status: 'published' } as never, draft: false, overrideAccess: true, context: { systemSeed: true } } as never);
  }
  const missing = RORDER.filter((id) => !docs.some((d) => d.routineId === id));
  console.log(JSON.stringify({ dryRun, routines: docs.length, missing, report }));
  process.exit(0);
}

main().catch((error) => {
  console.error(`r8-seed-routines failed: ${error instanceof Error ? error.message.slice(0, 300) : 'unknown error'}`);
  process.exit(1);
});
