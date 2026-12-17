/**
 * Client-log helpers (trainer side).
 *
 * Pure functions that keep each client's history separate from the trainer's
 * own workoutLog, and that re-ID an imported program so two clients never share
 * one program object. Extracted from the store so they can be unit-tested.
 */

import { generateId } from './formatters';
import { isFreeEntry } from './freeSessions';
import { migrateLogEntry } from './rx';

/** Collects every sessionTemplateId referenced by a program (staged or flat). */
export function programTemplateIds(program) {
  const ids = new Set();
  if (program?.stages?.length > 0) {
    program.stages.forEach((st) => (st.days ?? []).forEach((d) => ids.add(d.sessionTemplateId)));
  } else {
    (program?.days ?? []).forEach((d) => ids.add(d.sessionTemplateId));
  }
  return ids;
}

/**
 * Las entradas que cuentan para las cifras de UN programa (adherencia, ritmo):
 * sus sesiones y TODAS las libres (marcadas o no) desde `sinceTs` — el momento
 * en que el atleta se conectó al entrenador, o en que creó su programa si va
 * por su cuenta. Sesiones de otros programas (uno anterior, la demo) no
 * cuentan. Sin programa, todo el historial.
 */
export function entriesForProgram(log, program, sinceTs = 0) {
  if (!program) return log ?? [];
  const tplIds = programTemplateIds(program);
  return (log ?? []).filter((e) => (isFreeEntry(e)
    ? (e.timestamp ?? 0) >= sinceTs
    : tplIds.has(e.sessionTemplateId)));
}

/**
 * Splits client-owned entries out of a mixed workoutLog (legacy data model).
 * An entry belongs to a client when its sessionTemplateId is part of one of
 * that client's programs. Entries matching several clients (shared program —
 * the ambiguity this migration exists to eliminate) are copied to each.
 * Returns { personalLog, clientEntries: { [clientId]: entries[] } }.
 *
 * Los dueños salen de `programs` y no de `clients`: la lista del cliente ya no
 * se guarda, se deriva de `program.owner`.
 */
export function splitClientLogEntries(workoutLog, programs) {
  const templateOwners = {}; // templateId → [clientId, ...]
  Object.values(programs ?? {}).forEach((p) => {
    if (!p.owner || p.owner === 'me') return;
    programTemplateIds(p).forEach((tid) => {
      (templateOwners[tid] ??= []).push(p.owner);
    });
  });
  const personalLog   = [];
  const clientEntries = {};
  (workoutLog ?? []).forEach((e) => {
    const owners = templateOwners[e.sessionTemplateId];
    if (owners?.length) {
      owners.forEach((cid) => (clientEntries[cid] ??= []).push(e));
    } else {
      personalLog.push(e);
    }
  });
  return { personalLog, clientEntries };
}

/**
 * Computes the privacy-scoped slice of a client's history to send to their trainer.
 * Only sessions belonging to the trainer's program(s) leave the device, plus free
 * sessions logged after linking — the client's personal history stays local.
 * Mirrors the inline filter the store used to run; extracted so the trainer↔client
 * protocol can be simulated end-to-end in tests.
 *
 * @param {object}   args
 * @param {Array}    args.workoutLog             Client's full local log.
 * @param {object}   args.programs               id → program map (client side).
 * @param {object}   [args.customExercises]      id → def map (client side).
 * @param {string[]} [args.trainerProgramIds]    Program ids that came from the trainer.
 * @param {string}   [args.fallbackProgramId]    Active program id, used for legacy links
 *                                               created before trainerProgramIds existed.
 * @param {string}   [args.linkedAt]             ISO date the client linked to the trainer.
 * @param {string}   [args.lastProgramImportedAt] ISO date fallback when linkedAt is absent.
 * @returns {{ entries: Array, customExercises: object }}
 */
export function scopeFilterForUpload({
  workoutLog,
  programs,
  customExercises,
  trainerProgramIds,
  fallbackProgramId,
  linkedAt,
  lastProgramImportedAt,
}) {
  const progIds = trainerProgramIds?.length
    ? trainerProgramIds
    : [fallbackProgramId].filter(Boolean);

  const tplIds = new Set();
  progIds.forEach((pid) => programTemplateIds(programs?.[pid]).forEach((t) => tplIds.add(t)));

  const linkedTs = linkedAt
    ? new Date(linkedAt).getTime()
    : (lastProgramImportedAt ? new Date(lastProgramImportedAt).getTime() : 0);

  const entries = (workoutLog ?? []).filter((e) =>
    tplIds.has(e.sessionTemplateId) ||
    (isFreeEntry(e) && (e.timestamp ?? 0) >= linkedTs)
  );

  // Only ship custom-exercise defs the uploaded entries actually reference.
  const usedExIds = new Set(
    entries.flatMap((e) => (e.exercises ?? []).map((x) => x.exerciseId))
  );
  const relevantCustom = {};
  Object.entries(customExercises ?? {}).forEach(([id, def]) => {
    if (usedExIds.has(id)) relevantCustom[id] = def;
  });

  return { entries, customExercises: relevantCustom };
}

/**
 * Merges incoming entries into a client log — deduped by id, sorted by timestamp.
 *
 * `update: true` (the trainer's download from the slot) also lets an incoming
 * copy REPLACE the entry with its id when the content differs and it is not
 * older (`updatedAt`, last edit wins: E58): the client
 * patches entries after saving them (the recap's RPE and body weight), and
 * without this the trainer kept the first copy forever. Entries absent from
 * `incoming` are kept either way. File imports leave it off so they never
 * overwrite the trainer's copy (docs/specs/C04-qa-sep-conexion.md §3.2 d).
 *
 * A tombstone (`deletedAt`) never adds or replaces anything, and neither does
 * an id in `deleted` (the trainer's `deletedClientLogIds`): what the trainer deleted
 * stays deleted (E59).
 *
 * Returns `existing` itself when nothing is added or replaced (no re-render).
 */
export function mergeClientLog(existing, incoming, { update = false, deleted = {}, programs } = {}) {
  const base = existing ?? [];
  const byId = new Map(base.map((e) => [e.id, e]));
  const fresh = [];
  const replaced = new Map();
  for (const raw of incoming ?? []) {
    if (!raw.id || raw.deletedAt || deleted[raw.id]) continue;
    // Lo que llega puede ser de antes de P24-04 (de un móvil sin actualizar): a la forma nueva.
    const e = migrateLogEntry(raw, programs);
    const old = byId.get(e.id);
    if (!old) fresh.push(e);
    else if (update && (e.updatedAt ?? 0) >= (old.updatedAt ?? 0) && JSON.stringify(old) !== JSON.stringify(e)) replaced.set(e.id, e);
  }
  if (!fresh.length && !replaced.size) return base;
  return [...base.map((e) => replaced.get(e.id) ?? e), ...fresh]
    .sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));
}

/**
 * Re-IDs a program file payload: new program id + new session template ids,
 * remapping days (flat and staged), the template maps, and the included
 * workoutLog entries so the history stays linked to the re-ID'd templates.
 * Used when importing a file whose program id already belongs to another
 * client (or to the trainer) — prevents two clients sharing one program object.
 */
export function reidProgramFile(data) {
  const newProgramId = generateId('prog');
  const idMap  = {};
  const mapTpl = (tid) => (idMap[tid] ??= generateId('tpl'));
  const cloneDays = (days) =>
    (days ?? []).map((d) => ({ ...d, sessionTemplateId: mapTpl(d.sessionTemplateId) }));

  const program = {
    ...data.program,
    id:   newProgramId,
    // `days` solo si el fichero lo traía: un programa v4 no lo tiene, y
    // escribirlo aquí resucitaria el espejo que la fase 3 borro.
    ...(data.program.days ? { days: cloneDays(data.program.days) } : {}),
    ...(data.program.stages?.length
      ? { stages: data.program.stages.map((st) => ({ ...st, days: cloneDays(st.days) })) }
      : {}),
  };

  const remapTemplates = (src) => {
    const out = {};
    Object.entries(src ?? {}).forEach(([tid, tpl]) => {
      if (idMap[tid]) out[idMap[tid]] = { ...tpl, id: idMap[tid], programId: newProgramId };
      else out[tid] = tpl; // not referenced by this program — keep untouched
    });
    return out;
  };

  return {
    ...data,
    program,
    sessionTemplates: remapTemplates(data.sessionTemplates),
    // `userPrograms` ya no se escribe (desde v4 las sesiones van en una sola
    // clave), pero un fichero v1/v2/v3 la trae y sus ediciones tienen que
    // seguir enganchadas a los ids nuevos. No se borra: se lee.
    userPrograms:     remapTemplates(data.userPrograms),
    workoutLog: (data.workoutLog ?? []).map((e) =>
      idMap[e.sessionTemplateId] ? { ...e, sessionTemplateId: idMap[e.sessionTemplateId] } : e,
    ),
  };
}
