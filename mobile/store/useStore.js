/**
 * Mobile Zustand store — adapted from the web store.
 *
 * Key differences vs web:
 *  - Persistence: AsyncStorage instead of localStorage
 *  - No window / document / navigator DOM APIs
 *  - Vibration: expo-haptics instead of navigator.vibrate
 *  - File export: expo-file-system + expo-sharing
 *  - Navigation: imperatively via navigationRef (no window.scrollTo)
 *  - Import (document picker): not yet implemented — stubbed
 */

import { Platform, AppState } from 'react-native';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import * as FileSystem from 'expo-file-system/legacy'; // v19: legacy = readAsStringAsync, EncodingType, cacheDirectory
import * as Sharing    from 'expo-sharing';
import * as SecureStore from 'expo-secure-store';
import { uploadBackup, findOrCreateFolder, pruneOldBackups, deleteAllBackups, refreshAccessToken, listBackups, downloadBackup } from '../src/services/driveService';
import { GOOGLE_CLIENT_ID } from '../src/config/google';
import { copyName } from '../src/utils/names';
import { exSets, resolveRx, adHocLogFields, logRx, logExRx, migrateExConfig, migratePersistedExConfigs, migrateLogEntry, withStageIds, rowsWith, rowOfSet } from '../src/utils/rx';
import { RC_PRO_ENTITLEMENT } from '../src/config/revenuecat';
import { registerBackupTask, unregisterBackupTask } from '../src/tasks/driveBackupTask';
import {
  createClientSlot, clearClientCode, deletedSlots, uploadProgram, uploadTrainerLog, downloadHistory, downloadSlotProgram, uploadOverrides, deleteClientSlot, setSlotLocalId, saveClientPrivate, getClientPrivates, knownClients,
  updateTrainerNameForSlots, getTrainerSlots, reissueClientCode as reissueClientCodeRpc, offerTransfer, acceptTransfer,
  getSlotByClientCode, linkClientToSlot, seatOf, uploadHistory, releaseClientSlot, clientLostReason,
} from '../src/services/supabaseSync';
import {
  showCountdownNotification,
  dismissCountdownNotification,
  scheduleOsDoneNotification,
  cancelScheduledDoneNotification,
} from '../src/services/timerNotification';

// Shared data & utilities (resolved by Metro watchFolders)
import { EXERCISE_LIBRARY } from '../src/data/exerciseLibrary';
import { generateId } from '../src/utils/formatters';
import { splitClientLogEntries, mergeClientLog, reidProgramFile, scopeFilterForUpload, programTemplateIds } from '../src/utils/clientLogs';
import { programsOf, ownerClient, assignActiveProgram, deassignProgram } from '../src/utils/programOwnership';
import { linkGroupTemplateIds, recentExerciseRefs, pickLinkedConfig } from '../src/utils/exerciseLinks';
import { progressionChip } from '../src/utils/progression';
import { planSet } from '../src/utils/setPlan';
import { forTimeElapsed, blocksLogFrom } from '../src/utils/conditioningBlocks';
import { normName } from '../src/utils/sessionText';
import { presetFromEntry, freeTemplateFromPreset, isFreeEntry, programTemplateOf } from '../src/utils/freeSessions';
import { programSignature } from '../src/utils/programSignature';
import { buildClientCard, buildClientPrograms, saveSig, applyClientCard, applyClientPrograms } from '../src/utils/clientSave';
import { withMeasures, withoutMeasure } from '../src/utils/metrics';
import { sessionStats } from '../src/utils/sessionStats';
import { clientLink, linkOf, isReadOnly, withApp as isWithApp, canSend, canSave, slotFacts, codeGiven, moveOwner, migrateClientLinks, cardWithoutState, NO_SLOT, SLOT_LOST, CODE_CLEARED } from '../src/utils/clientLink';
import { isNetworkError } from '../src/utils/networkError';
import { FREE, NEW_WITH_APP, forPlan, fitsFree, clientLimitReason, connectReason, templateCounts, isClientFrozen as isClientFrozenRule, lockedClientIds, proStillValid } from '../src/utils/freePlan';
import {
  progressBlob, progressChanged, mergeProgressOnImport, withStages, ensureStages, closeOpenStage, allProgramDays,
  athleteProgress, applyProgress, normalizeProgress, recordSession, stageReset, localDay,
  substitutionPatch,
} from '../src/utils/stageProgress';
import { applyRx } from '../src/utils/stageRx';
import { isStageLocked } from '../src/utils/stageLocks';
import { consumeOverride, stampForSend, dropConsumed, migrateOverrides, headAt, isPrepared } from '../src/utils/sessionOverride';
import { buildBackupJson, BACKUP_STORAGE_KEY } from '../src/utils/backupPayload';
import { migrateLegacySession } from '../src/config/supabase';
import {
  trainerCandidateFromIdToken, trainerCandidateFromCode, trainerCandidateNewCode, adoptTrainer,
  trainerSessionUserId, signInTrainerWithCode, signOutTrainer,
  ensureClientSession, clientSessionUserId, clientProvider, clientCandidateFromIdToken, adoptClient, signOutClient,
  deleteTrainerUser, deleteClientUser, trainerUserGone, candidateHasClients,
} from '../src/services/supabaseAuth';
// Program generation — static imports (Metro no soporta dynamic import() de forma fiable)
import { rankArchetypes, ARCHETYPES } from '../src/data/archetypes';
import { EQUIP_PRESETS } from '../src/utils/equipmentPresets';
import { migrateExerciseRefs } from '../src/utils/exerciseIdMigration';
import { cleanVariant, isEmptyVariant } from '../src/utils/variants';
import { compose } from '../src/utils/exerciseIdentity';
import { adaptArchetype } from '../src/utils/archetypeAdapter';
import { nextIdentityColor, withIdentityColors } from '../src/utils/identityColor';

// Mobile i18n instance
import i18n from '../src/i18n';

// Navigation ref (wired up in App.js)
import { navigateTo, navigationRef } from '../src/navigation/navigationRef';
import { newFlow, initialRouteFor, entryTab } from '../src/utils/onboardingFlow';

/**
 * Respuestas del onboarding → forma que consume el motor.
 *
 * Idempotente a propósito: la pantalla la aplica antes de rankear y adaptar para
 * su preview, y el store la vuelve a aplicar al generar. Si cada uno normalizara
 * a su manera, el programa previsualizado y el guardado podrían no coincidir.
 */
export function normalizeOnboardingAnswers(answers) {
  const equipment = answers.equipment ?? [];
  // A5: 'bodyweight' es un id de UI, no de equipo real — `exerciseFitsEquipment`
  // ya trata [] como "sólo peso corporal".
  if (equipment.includes('bodyweight')) return { ...answers, equipment: [] };
  // Quien declara máquinas tiene poleas: el gimnasio que tiene unas tiene las otras.
  if (equipment.includes('machines') && !equipment.includes('cables')) {
    return { ...answers, equipment: [...equipment, 'cables'] };
  }
  return { ...answers, equipment };
}

// ─── Initial state ─────────────────────────────────────────────────────────────

// El lado cliente sin entrenador. Una sola definición: el estado inicial,
// desconectarse y borrar la cuenta la comparten.
const EMPTY_CLIENT_SYNC = {
  slotId:                null,  // trainer_clients row id
  clientCode:            null,  // the code the client entered
  supabaseUserId:        null,  // anonymous Supabase user id (or social user id if linked)
  googleLinked:          false, // true once the client has linked a social account
  linkedProvider:        null,  // 'google' | 'apple' — cuál. null en los vinculados antes de que hubiera Apple (siempre Google)
  trainerName:           null,  // trainer's display name (read from trainer_name column)
  pendingUpload:         false, // true when last sessions upload failed
  uploadDue:             false, // hay algo por subir (programado o fallido); aparte de pendingUpload, que enciende el aviso de error
  lastSyncedAt:          null,  // ISO — timestamp of last successful upload to trainer
  lastProgramImportedAt: null,  // ISO — timestamp of last program import (used to detect trainer updates)
  lastAppliedStageActivation: null, // `stageActivatedAt` already applied — a new one means the trainer moved this client
  syncErrorAt:           null,  // ISO — timestamp of last failed upload to trainer
  lostAt:                null,  // ISO — el servidor dijo que ya no tiene asiento (C09 §4.3)
  lostReason:            null,  // 'identity' (este móvil perdió su sesión) | 'taken' (alguien entró con su código) | 'gone' (su entrenador)
  pendingProgramUpdate:  null,  // { programJson, updatedAt, diff[] } — awaiting user action
  previousActiveProgramId: null, // el programa de antes de conectarse, para volver a él al salir
  trainerProgramIds:     [],    // program ids imported from the trainer — scope of history uploads
  linkedAt:              null,  // ISO — when the client connected (free sessions before this stay private)
  pendingOverrides:      {},    // { [templateId]: override } — trainer's next-session prescriptions, consumed on save
  releaseDue:            null,  // slotId que se soltó aquí pero no en el servidor (sin red); `_flushRelease` lo reintenta (E52)
};

// La cuenta de Google/Apple con la que un cliente busca su asiento en otro
// móvil, entre «buscar» y «confirmar». En memoria y nada más: es una sesión.
let _clientCandidate = null;

// La suelta del asiento (`_flushRelease`) en vuelo: entrar en un asiento espera a que acabe.
let _releasing = null;
// `retrySendQueue` en vuelo: NetInfo, primer plano y el arranque llegan a la vez (U15-01).
let _sendingPending = null;
// C10-04: `uploadLocalClients` en vuelo: el refresco, crear la cuenta y volver a primer plano llegan a la vez.
let _uploadingLocal = null;
// I04-03: un envío por cliente a la vez (cadena de promesas por `clientId`).
const _sendChain = {};
// Reintento con espera mientras quede algo en cola, por si NetInfo no ve el corte (E83).
const RETRY_MS = [30_000, 120_000, 600_000];
let _retryTimer = null;
let _retryStep = 0;
// C10-05: `saveClients` en vuelo (un solo recorrido a la vez) y la marca de «este `set` es el de guardar»,
// para que el suscriptor de abajo no se rearme por el `savedSig` que escribe el propio guardado.
let _savingClients = null;
let _ownSaveWrite = false;


// M04-03: código de RevenueCat → clave i18n y acción del diálogo (retry · ok · restore). «Sin cargo» solo
// en los fallos previos al cobro. Sin «Contactar» hasta que exista el correo de soporte (M02-07).
const PURCHASE_ERRORS = {
  NETWORK_ERROR:                            { key: 'errNetwork',     action: 'retry' },
  STORE_PROBLEM_ERROR:                      { key: 'errStore',       action: 'retry' },
  PURCHASE_NOT_ALLOWED_ERROR:               { key: 'errNotAllowed',  action: 'ok' },
  PRODUCT_NOT_AVAILABLE_FOR_PURCHASE_ERROR: { key: 'errNoProduct',   action: 'ok' },
  RECEIPT_ALREADY_IN_USE_ERROR:             { key: 'errReceiptUsed', action: 'restore' },
};
const storeName = () => (Platform.OS === 'ios' ? 'App Store' : 'Google Play');
function explainPurchaseError(RC, e) {
  const hit = Object.entries(PURCHASE_ERRORS).find(([name]) => e?.code != null && e.code === RC.PURCHASES_ERROR_CODE?.[name]);
  const { key, action } = hit?.[1] ?? { key: 'errPurchaseFail', action: 'retry' };
  return { error: i18n.t(`paywall.${key}`, { store: storeName() }), action };
}
// ── Sesión de entrenador ───────────────────────────────────────────────────────
// Antes de hablar con el servidor como entrenador, la sesión de entrenador
// tiene que ser la de `trainerSync.userId` (C09 §3). Con código se rehace sola
// (mismo código, mismo usuario). Google y Apple no se renuevan en silencio:
// `TRAINER_LOGIN_NEEDED`, y Mi cuenta ofrece volver a entrar.
// La sesión de cliente vive aparte (`clientSupabase`): nada de aquí la toca.
function trainerLoginNeeded(mode) {
  const how = i18n.t(`account.short.${mode === 'apple' ? 'apple' : 'google'}`);
  return Object.assign(new Error(i18n.t('account.loginNeededError', { how })), { code: 'TRAINER_LOGIN_NEEDED' });
}

// Única forma de escribir en una ficha ya existente (I04-04): si se borró
// mientras se esperaba un `await`, no hace nada en vez de crear una fantasma.
// `patch` es un objeto, o una función de la ficha actual que lo devuelve.
function patchClient(s, id, patch) {
  const c = s.clients[id];
  if (!c) return {};
  return { clients: { ...s.clients, [id]: { ...c, ...(typeof patch === 'function' ? patch(c) : patch) } } };
}

// Los clientes como los cuenta el plan gratis en la cuenta puesta (freePlan.js `forPlan`).
const _planClients = (s) => forPlan(s.clients, s.trainerSync.userId, s.ui.linking);

// Quita la marca de «alta en vuelo» (E42) de una ficha, venga bien o mal.
// `ui.linking` no se persiste: si la app muere en mitad de un alta, no queda reserva.
const _clearLinking = (s, id) => ({ ui: { ...s.ui, linking: withoutKey(s.ui.linking, id) } });

// I04-03: pone o quita la marca de «en cola» de un tipo de envío en la ficha.
// No escribe si ya está como se pide (no despierta a los suscriptores en balde).
function _setQueued(clientId, kind, on) {
  const cur = useStore.getState().clients[clientId]?.sendPending;
  if (!!cur?.[kind] === on) return;
  useStore.setState((s) => patchClient(s, clientId, (c) => {
    const next = { ...c.sendPending, [kind]: true };
    if (!on) delete next[kind];
    return { sendPending: Object.keys(next).length ? next : undefined };
  }));
}

// Cambiar o salir de cuenta vacía la cola (N-09): lo que se mandó era de la otra cuenta.
const _withoutQueue = (clients) =>
  Object.fromEntries(Object.entries(clients).map(([id, c]) => [id, c.sendPending ? { ...c, sendPending: undefined } : c]));

// C10-05 (N-18): la firma de lo que hay por guardar de una ficha, o null si no hay nada. Por guardar =
// puede guardarse (`canSave`), no está congelada (R-E2), ya está recuperada (`programMissing`: una ficha
// a medias pisaría en el servidor la buena) y su firma no es la de lo último guardado.
function _pendingSig(s, c) {
  if (!c || c.programMissing || !canSave(linkOf(c, s.trainerSync.userId))) return null;
  if (isClientFrozenRule({ isPro: s.profile.isPro, clients: _planClients(s), freeClientIds: s.profile.freeClientIds }, c.id)) return null;
  const sig = saveSig(s, c.id);
  return sig !== (c.savedSig ?? null) ? sig : null;
}

// Los ids por guardar. Memoizado por las referencias de lo que entra en la firma: el selector de Mi cuenta
// y el temporizador lo llaman con cada cambio del store y calcular firmas de todos es lo caro.
let _pendingMemo = null;
function pendingSaveIds(s) {
  const key = [s.clients, s.programs, s.sessionTemplates, s.customExercises, s.clientLogs, s.tagRegistry, s.goalRegistry, s.metrics, s.trainerSync.userId, s.profile.isPro, s.profile.freeClientIds, s.ui.linking];
  if (_pendingMemo && key.every((v, i) => v === _pendingMemo.key[i])) return _pendingMemo.ids;
  const ids = Object.keys(s.clients).filter((id) => _pendingSig(s, s.clients[id]));
  _pendingMemo = { key, ids };
  return ids;
}

// Un solo temporizador: 30 s, 2 min y luego cada 10 min mientras quede algo en
// cola o por guardar en la cuenta (C10-05); vacío, se para y la escala vuelve a empezar.
// Se llama tras cualquier cambio de la cola o del guardado. Con `ui.online === false` sigue,
// pero `retrySendQueue` y `saveClients` no intentan.
function _syncRetryTimer() {
  const s = useStore.getState();
  const queued = Object.values(s.clients).some((c) => c.sendPending) || pendingSaveIds(s).length > 0;
  if (!queued) {
    clearTimeout(_retryTimer);
    _retryTimer = null; _retryStep = 0;
    return;
  }
  if (_retryTimer) return;
  _retryTimer = setTimeout(() => {
    _retryTimer = null;
    _retryStep = Math.min(_retryStep + 1, RETRY_MS.length - 1);
    useStore.getState().retrySendQueue();
    useStore.getState().saveClients();
  }, RETRY_MS[_retryStep]);
  _retryTimer.unref?.();   // en los tests no retiene el proceso
}

async function _ensureTrainerSession(trainerSync) {
  if (!trainerSync.userId) throw Object.assign(new Error(i18n.t('account.noAccountError')), { code: 'NO_TRAINER_ACCOUNT' });
  const ok = (await trainerSessionUserId()) === trainerSync.userId
    || (trainerSync.mode === 'code' && !!trainerSync.code
        && (await signInTrainerWithCode(trainerSync.code)) === trainerSync.userId);
  // Todo lo del entrenador pasa por aquí: es el sitio donde enterarse de que
  // hay que volver a entrar, para avisarlo en Clientes y en Mi cuenta. Un
  // fallo de red lanza antes y no cambia nada.
  setTrainerLoginNeeded(!ok);
  if (!ok) throw trainerLoginNeeded(trainerSync.mode);
}

/** `trainerLoginNeeded`: sin persistir; se vuelve a saber en la primera llamada al servidor. */
function setTrainerLoginNeeded(value) {
  if (useStore.getState().trainerLoginNeeded !== value) useStore.setState({ trainerLoginNeeded: value });
}

/** El asiento lo ocupa alguien que entró con Google/Apple (C09 §4.7): con el código no se entra. */
function seatLockedError() {
  return Object.assign(new Error(i18n.t('trainer.errSeatLocked')), { code: 'SEAT_LOCKED' });
}

/**
 * El código es de un cliente MÍO (entrenador y cliente en el mismo móvil). Entrar
 * con él traería aquí, como míos, su programa, sus sesiones y su historial, que
 * ya viven en este móvil a su nombre: se para antes de tocar el asiento.
 */
const canonCode = (c) => (c ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
function ownClientError(clients, code) {
  const want = canonCode(code);
  if (!want || !Object.values(clients ?? {}).some((c) => canonCode(c.code) === want)) return null;
  return Object.assign(new Error(i18n.t('trainer.errOwnClient')), { code: 'OWN_CLIENT' });
}

// El programa del entrenador de este cliente: el activo si es suyo, si no el último que
// llegó. Su progreso es lo que se sube y lo que se conserva al aplicar un programa nuevo (E57).
const trainerProgramOf = (clientSync, activeId) => {
  const ids = clientSync.trainerProgramIds ?? [];
  return !ids.length || ids.includes(activeId) ? activeId : ids[ids.length - 1];
};
// Lo que pasa a una ficha cuando se cancela su invitación, aquí o en otro móvil: vuelve a «sin app».
const UNINVITED = {
  ...NO_SLOT,
  programDirty: false, overridesDirty: false, programUploadedSig: null,
  remoteSessionsCount: 0,
};
// Lo que de `workoutLog` sale hacia el entrenador (solo sus programas y las libres
// posteriores a conectarse). Lo comparten la subida y las lápidas (E68).
const uploadScope = (s, workoutLog, customExercises) => scopeFilterForUpload({
  workoutLog,
  programs: s.programs,
  customExercises,
  trainerProgramIds:     s.clientSync.trainerProgramIds,
  fallbackProgramId:     s.profile.activeProgramId,
  linkedAt:              s.clientSync.linkedAt,
  lastProgramImportedAt: s.clientSync.lastProgramImportedAt,
});
// La lápida de lo que se borra de `workoutLog`: solo conectado y si la entrada
// estaba en el alcance de la subida (E68).
const tombstonesFor = (s, removed) => {
  if (!s.clientSync.slotId || !removed.length) return {};
  const inScope = new Set(uploadScope(s, removed, {}).entries);
  const now = Date.now();
  return Object.fromEntries(removed.filter((e) => inScope.has(e)).map((e) => [e.id, now]));
};
/** ¿Tiene la cuenta `userId` clientes con hueco? Son los que un cambio de cuenta no puede perder. */
const hasCloudClients = (clients, userId) => Object.values(clients ?? {}).some((c) => canSave(linkOf(c, userId)));

// Dropset actions all touch the `drops` array of the LAST work set only
// (dropset is prescribed as "last set carries drops", never an arbitrary one).
function updateLastSetDrops(setsState, exerciseId, updater) {
  const sets = setsState[exerciseId] ?? [];
  if (sets.length === 0) return setsState;
  const lastIdx = sets.length - 1;
  const updated = sets.map((st, i) =>
    i === lastIdx ? { ...st, drops: updater(st.drops ?? [], st) } : st
  );
  return { ...setsState, [exerciseId]: updated };
}

/**
 * Las sesiones de un fichero, en la forma que usa el store.
 *
 * Hasta v3 viajaban en DOS claves —`sessionTemplates` (los originales) y
 * `userPrograms` (la capa de ediciones encima)— y desde v4 en una. Al leer una
 * v1/v2/v3 gana `userPrograms`, que era lo que su dueño veía en pantalla.
 */
/**
 * Las viejas `freeSessionPresets` convertidas en sesiones libres
 * (T06-free-sessions.md §4.5). Id derivado del `presetId`: importar dos veces el
 * mismo backup pisa la misma sesión en vez de duplicarla.
 */
function freeTemplatesFromPresets(presets, lib) {
  return Object.fromEntries((presets ?? []).map((preset) => {
    const id = `tpl_${preset.presetId}`;
    return [id, freeTemplateFromPreset(preset, { id, newBlockId: () => generateId('blk'), lib })];
  }));
}

function mergeFileSessions(current, file) {
  return { ...current, ...(file.sessionTemplates ?? {}), ...(file.userPrograms ?? {}) };
}

/**
 * Un programa que llega de fuera, en la forma que usa el store.
 *
 * Sube v1/v2 (`mode` + `clientId`) al modelo `owner`/`kind` y garantiza etapas.
 * Hay DOS puertas por las que entran programas ajenos —`importData` e
 * `importForClient`— y las dos pasan por aquí; la segunda, además, reasigna el
 * dueño después (spec §3.2).
 */
function normalizeIncomingProgram(p) {
  // El progreso, en la forma de semanas: un `.fitdata` viejo trae ciclos
  // (P08-weeks-model.md §5.4).
  const staged = normalizeProgress(ensureStages(p));
  if (staged.owner) return staged;                  // v3
  const { mode, clientId, ...rest } = staged;       // v1 / v2
  return {
    ...rest,
    // `mode: 'personal'` es una AFIRMACIÓN del emisor ("esto es tuyo") y gana
    // sobre el `clientId` que el exportador viejo se dejaba dentro del fichero.
    // Sin esa precedencia, el `.fitdata` v2 que un entrenador ya mandó a su
    // cliente entraría como programa de un cliente que en ese móvil no existe:
    // invisible, y sin un solo error por el camino.
    owner: mode === 'personal' ? 'me' : (clientId ?? 'me'),
    kind:  mode === 'template' ? 'template' : 'program',
  };
}

/**
 * El trozo de estado con un programa, sus sesiones y —si se pide— su historial
 * FUERA. Un solo camino de borrado, del que cuelgan `deleteProgram` y
 * `deleteClient` (spec §3.4).
 *
 * Antes cada uno borraba lo que se acordaba, y ninguno de los dos borraba las
 * sesiones: cada programa o cliente borrado dejaba sus `tpl_*` huérfanos para
 * siempre en el estado persistido y en cada `.fitdata`.
 *
 * COMPONE: para encadenar purgas hay que ir pasando el estado resultante, no
 * llamar varias veces sobre el mismo `s`.
 */
function purgeProgram(s, programId, { deleteHistory = false } = {}) {
  const program = s.programs[programId];
  if (!program) return {};
  const tplIds = programTemplateIds(program);   // Set; recorre TODAS las etapas

  const programs = { ...s.programs };         delete programs[programId];
  const sessions = { ...s.sessionTemplates }; tplIds.forEach((id) => delete sessions[id]);

  const ownerId   = program.owner;
  const isMine    = ownerId === 'me';
  const clientLog = !isMine ? s.clientLogs[ownerId] : null;

  return {
    programs,
    sessionTemplates: sessions,
    ...(deleteHistory && isMine
      ? { workoutLog: s.workoutLog.filter((e) => !tplIds.has(e.sessionTemplateId)) } : {}),
    ...(deleteHistory && clientLog
      ? { clientLogs: { ...s.clientLogs, [ownerId]: clientLog.filter((e) => !tplIds.has(e.sessionTemplateId)) } } : {}),
    // Invariante 4: nadie se queda apuntando a un programa que ya no existe.
    ...(!isMine && s.clients[ownerId]?.activeProgramId === programId
      ? { clients: { ...s.clients, [ownerId]: deassignProgram(s.clients[ownerId]) } } : {}),
    ...(isMine && s.profile.activeProgramId === programId
      ? { profile: { ...s.profile, activeProgramId: null } } : {}),
  };
}

// Borrados de cliente que aún se pueden deshacer (C10-07): clientId → foto en memoria.
// Nunca se persiste: si la app se cierra durante el toast, el servidor no se enteró y
// el siguiente refresco recupera al cliente (el lado seguro).
const UNDO_DELETE_MS = 5000;
const _undoableDeletes = new Map();

const INITIAL_PROFILE = {
  name: 'Usuario',
  activeProgramId: null,
  onboardingAnswers: {},
  onboardingCompleted: false,
  setupComplete: false,   // true al acabar (o saltar) el recorrido de entrada
  goals: [],
  bodyWeight: null,
  loadPeriod: '3m',   // periodo único de la pestaña Carga: 1m · 3m · 6m (T11-01)
  theme: 'formaFit',
  // Por defecto NO Pro. Era `true`, y como `checkProStatus` conserva el valor
  // cuando la comprobacion falla —correcto: no se revoca a un cliente de pago
  // por quedarse sin cobertura—, cualquiera sin modulo nativo o con la clave de
  // iOS sin rellenar se quedaba Pro para siempre. En desarrollo hay dos vias
  // explicitas: EXPO_PUBLIC_FORCE_PRO=true y el interruptor PRO/FREE del menu,
  // que solo existe bajo __DEV__.
  isPro: false,
  // De la última información de RevenueCat aplicada (E46): fin del periodo, si
  // es pago único y su fecha. Sin red, `proStillValid` decide con ellos.
  proExpiresAt: null,
  proLifetime: false,
  proCheckedAt: null,
  // PRO por traspasar desde esta cuenta de RevenueCat (E45): se reintenta al
  // arrancar: aquí quedan los intentos de arranque que le quedan.
  proTransferLeft: 0,
  // Con quién sigue sin Pro, si tiene más clientes de los que caben (M01 §4.6).
  // Solo se consulta en ese caso: el valor por defecto no necesita migración.
  freeClientIds: [],
  proTabsHidden: false,
  scrubRuler: true,       // U10-01: la casilla se despliega en una regla al arrastrar
  tipsSeen: {},           // U17-01: recorridos y avisos ya vistos `{ [id]: true }`. De este móvil: ni backup ni Supabase
  language: 'es',
  weightUnit: 'kg',
};

const INITIAL_ACTIVE_SESSION = {
  templateId: null,
  setsState: {},
  startedAt: null,
  notes: '',
  exerciseNotes: {},   // { [exerciseId]: string } — client feedback per exercise
  // La variante de HOY, si difiere de la del programa (P09-exercise-variants.md §5.1).
  // Sin clave = la del programa; `{}` = hoy sin especificar.
  variants:      {},   // { [exerciseId]: { grip?, width? } }
  adHocExercises: [],
  freeSessionName: '',
  freeBlocks: [],      // bloques creados DURANTE una sesión libre (no hay plantilla donde guardarlos)
  blockState: {},      // { [blockId]: { startedAt, finishedAt, rounds, extraReps, failed[], timeSec } }
  // Entreno de un cliente sin app, apuntado por el entrenador (C05-trainer-logging.md §3.3).
  forClient: null,     // id del cliente dueño del entreno; null = mío
  loggedAt:  null,     // ms del día elegido en «Apuntar sesión pasada»; null = ahora
  logOnly:   false,    // modo registro: sin reloj ni descansos (§3.3)
};

const EMPTY_LOG = [];

/**
 * El historial del dueño del entreno en curso: el mío o el de un cliente.
 * Una referencia estable cuando el cliente aún no tiene historial, para que un
 * selector de Zustand no devuelva un array nuevo en cada render.
 */
export function ownerLogOf(state, clientId = state.activeSession.forClient) {
  return clientId ? (state.clientLogs[clientId] ?? EMPTY_LOG) : state.workoutLog;
}

/**
 * Las series de cada ejercicio en el Workout: las de lo preparado si vale ese día
 * (A1, P24 §10), si no las del programa. Lo mismo que juzga `saveSession`.
 */
function sessionSetCount(state, templateId, forClient, at) {
  const map = forClient ? state.clients[forClient]?.nextOverrides : state.clientSync.pendingOverrides;
  const head = headAt(map?.[templateId], at);
  const library = state.getEffectiveLibrary();
  return (ex) => {
    const patch = head?.exercises?.[ex.exerciseId];
    const rx = patch ? resolveRx(ex, library[ex.exerciseId], { patch }) : null;
    return rx?.prepared ? exSets(rx) : exSets(ex);
  };
}

/**
 * Bloques de acondicionamiento de la sesión en curso. La sesión libre no tiene
 * plantilla: los suyos viven en el propio `activeSession`.
 */
function activeSessionBlocks(state) {
  const { activeSession } = state;
  if (!activeSession.templateId) return [];
  if (activeSession.templateId === '__free__') return activeSession.freeBlocks ?? [];
  return state.getEffectiveTemplate(activeSession.templateId)?.blocks ?? [];
}


const INITIAL_UI = {
  view: 'home',
  toast: null,
  online: true,   // U15-01: NetInfo (App.js). Fuera del partialize.
  restTimer: { active: false, remaining: 0, total: 0, exerciseName: '', endAt: 0 },
  _editingProgramId: null,
  // P16-01: copia del editor al entrar en su base. Fuera del partialize.
  _editorDraft: null,
  _viewingProgramId: null,
  _blockPickerResult: null,
  homeTab: 'session',
  paywallReason: null,  // M01 §4.2: el paywall abierto; lo pone «Hazte PRO» de la hoja de límite o quien lo abre a propósito
  limitReason: null,    // M04-02: la hoja de límite; lo pone una acción que choca con el plan gratis
  limitClientId: null,  // el cliente que se tocó, para el motivo `frozen`
  linking: {},          // C10-01: altas en vuelo `{ [clientId]: true }` (E42); la plaza ya está reservada. Fuera del partialize.
  saveFailed: false,    // C10-05: el último recorrido de guardar en la cuenta falló (red u otra cosa); Mi cuenta lo dice
  uploadingClients: null, // C10-04: `{ done, total }` mientras se suben las fichas `local` a la cuenta (§5); null el resto del tiempo
};

/** Una copia del objeto sin esa clave. */
const withoutKey = (obj, key) => Object.fromEntries(Object.entries(obj ?? {}).filter(([k]) => k !== key));

// ─── Sesiones de una etapa ─────────────────────────────────────────────────────
// Las letras llegan hasta G: el alta manual permite 7 sesiones por semana, el
// mismo techo que la pregunta de días del onboarding. Los colores de día son 6
// y se repiten (`% DAY_COLORS.length`), que es como estaba escrito ya.
// Estaban copiados en las tres acciones que crean sesiones; ahí el índice 6
// caía en el `?? String(i + 1)` y la séptima sesión se llamaba "7" en vez de "G".
const DAY_LABELS = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
const DAY_COLORS = ['var(--day1)', 'var(--day2)', 'var(--day3)', 'var(--day4)', 'var(--day5)', 'var(--day6)'];

// ─── Program diff helper ──────────────────────────────────────────────────────
/**
 * Compares the current active program with an incoming programJson from the trainer.
 * Devuelve las líneas como `{ k, p }` —clave de `programUpdate.diff` y sus
 * parámetros— y no como texto: el store no traduce, y así el modal las pinta
 * en el idioma de la app cuando se abre (U34). `stageN`/`sessionN` son el
 * número de etapa o sesión cuando no tienen nombre.
 */
export function buildProgramDiff(storeState, newProgramJson, lastActivation = null) {
  const { programs, profile, sessionTemplates } = storeState;
  const oldProg = programs[profile.activeProgramId];
  if (!oldProg) return [{ k: 'newProgram' }];

  const newPrograms    = { ...(newProgramJson.programs ?? {}), ...(newProgramJson.program ? { [newProgramJson.program.id]: newProgramJson.program } : {}) };
  const newProg        = newPrograms[profile.activeProgramId] ?? Object.values(newPrograms)[0];
  // El fichero v1/v2/v3 traía las sesiones en dos claves; el `userPrograms` de
  // uno viejo gana, que era la capa de ediciones. Desde v4 sólo viene una.
  const newTemplates   = { ...(newProgramJson.sessionTemplates ?? {}), ...(newProgramJson.userPrograms ?? {}) };
  const oldTemplates   = sessionTemplates;

  const getStages = (p) => p?.stages?.length > 0 ? p.stages : [{ days: p?.days ?? [], name: 'Principal' }];
  const oldStages = getStages(oldProg);
  const newStages = getStages(newProg);

  const lines = [];

  // Un cambio de etapa activa reinicia los contadores de esa etapa: es lo más
  // gordo que puede traer una actualización y hasta ahora pasaba en silencio.
  const activation = newProg?.stageActivatedAt ?? null;
  if (activation && activation !== lastActivation) {
    const idx   = newProg?.currentStageIndex ?? 0;
    const moved = newStages[idx];
    if (moved) {
      // Mismo índice que el del cliente: el entrenador reinició esa etapa, no lo movió.
      // Con una sola etapa no tiene nombre visible: se usa el del programa.
      const restarted = idx === (oldProg.currentStageIndex ?? 0);
      const name = newStages.length === 1 ? newProg.name : moved.name;
      if (restarted) lines.push(name ? { k: 'stageRestarted', p: { name } } : { k: 'stageRestartedUnnamed' });
      else lines.push(moved.name ? { k: 'movedTo', p: { name: moved.name } } : { k: 'movedToUnnamed' });
    }
  }

  const stageDiff = newStages.length - oldStages.length;
  if (stageDiff > 0) lines.push({ k: 'stagesAdded',   p: { count: stageDiff } });
  if (stageDiff < 0) lines.push({ k: 'stagesRemoved', p: { count: -stageDiff } });

  for (let si = 0; si < Math.min(oldStages.length, newStages.length); si++) {
    const oldDays = oldStages[si].days ?? [];
    const newDays = newStages[si].days ?? [];
    const multiStage = oldStages.length > 1;
    const sesDiff = newDays.length - oldDays.length;

    // Un cambio de candado suele venir solo, sin nada más: sin esta línea el
    // cliente vería "Cambios menores en el programa" para lo único que le importa.
    if (!!oldStages[si].locked !== !!newStages[si].locked) {
      const stage = newStages[si].name ? { stage: newStages[si].name } : { stageN: si + 1 };
      lines.push({ k: newStages[si].locked ? 'stageLocked' : 'stageUnlocked', p: stage });
    }

    if (sesDiff !== 0) {
      const p = { count: Math.abs(sesDiff), delta: `${sesDiff > 0 ? '+' : ''}${sesDiff}`, n: si + 1 };
      lines.push({ k: multiStage ? 'stageSessions' : 'sessions', p });
    }

    for (let di = 0; di < Math.min(oldDays.length, newDays.length); di++) {
      const oldEx = (oldTemplates[oldDays[di].sessionTemplateId]?.exercises ?? []).length;
      const newEx = (newTemplates[newDays[di].sessionTemplateId]?.exercises ?? []).length;
      const exDiff = newEx - oldEx;
      if (exDiff !== 0) {
        const session = newDays[di].label ? { session: newDays[di].label } : { sessionN: di + 1 };
        lines.push({ k: 'exercises', p: { ...session, count: Math.abs(exDiff), delta: `${exDiff > 0 ? '+' : ''}${exDiff}` } });
      }
    }
  }

  const orderOf = (p) => p?.sessionOrder ?? 'rotation';
  if (orderOf(oldProg) !== orderOf(newProg)) lines.push({ k: `order_${orderOf(newProg)}` });
  return lines.length > 0 ? lines : [{ k: 'minor' }];
}

// ─── Persistencia ──────────────────────────────────────────────────────────────

/**
 * La sesión en curso vive en su propia clave, fuera del blob principal
 * (`docs/specs/U01-rediseno.md` §3). Antes iba dentro del `partialize`, así que
 * cada tecla del campo de peso serializaba el estado entero — historial de
 * todos los clientes incluido, megabytes para un entrenador.
 */
export const SESSION_STORAGE_KEY = `${BACKUP_STORAGE_KEY}_session`;

/**
 * Sustituye a `createJSONStorage(() => AsyncStorage)`, que serializa antes de
 * que podamos decidir si merece la pena escribir.
 *
 * Zustand llama a `setItem` en CADA `set()` sin comparar nada
 * (`zustand/middleware.js:367`). Con la sesión en curso fuera del `partialize`,
 * teclear un peso ya no cambia ninguna de estas claves — así que la comparación
 * superficial de referencias corta la escritura entera, serialización incluida,
 * que es donde estaba el coste.
 *
 * Comparar por referencia y no por contenido es válido porque ninguna acción
 * del store muta en sitio los objetos de primer nivel del estado persistido:
 * todas devuelven objetos nuevos. Las únicas que sí mutan son las migraciones
 * de `onRehydrateStorage` — de ahí el `lastPersisted = null` de después de
 * hidratar.
 */
let lastPersisted = null;
const persistStorage = {
  getItem: async (name) => {
    const raw = await AsyncStorage.getItem(name);
    return raw ? JSON.parse(raw) : null;
  },
  setItem: async (name, value) => {
    const next = value.state;
    const keys = Object.keys(next);
    if (lastPersisted
        && keys.length === Object.keys(lastPersisted).length
        && keys.every((k) => next[k] === lastPersisted[k])) return;
    lastPersisted = next;
    await AsyncStorage.setItem(name, JSON.stringify(value));
  },
  removeItem: (name) => AsyncStorage.removeItem(name),
};

// ─── Store ─────────────────────────────────────────────────────────────────────

export const useStore = create(
  persist(
    (set, get) => ({
      // ── State ──────────────────────────────────────────────────────────────
      profile: INITIAL_PROFILE,
      workoutLog: [],
      // Per-client histories (trainer side). Kept separate from the trainer's
      // own workoutLog so personal and client data never mix.
      // The trainer's copy is append-only: client-side deletions never remove
      // entries here — it's the trainer's professional record of the client.
      // Shape: { [clientId]: WorkoutEntry[] } — sorted by timestamp asc.
      clientLogs: {},
      // Lo borrado del historial y cuándo, `{ [id]: deletedAt }`. Nunca se podan
      // (E59), y las lápidas no entran en `workoutLog` ni `clientLogs`. Dos mapas,
      // uno por papel (E68):
      //  · `deletedLogIds` (cliente): entradas de `workoutLog` borradas ESTANDO
      //    conectado y dentro de lo que se sube al entrenador. Se sube en
      //    `deleted` para que el servidor no las resucite; al desconectarse se
      //    vacía. Lo personal que nunca salió del móvil no deja rastro.
      //  · `deletedClientLogIds` (entrenador): entradas de `clientLogs` borradas,
      //    solo para no volver a bajarlas. No se sube.
      deletedLogIds: {},
      deletedClientLogIds: {},
      activeSession: INITIAL_ACTIVE_SESSION,
      ui: INITIAL_UI,

      // Google Drive backup
      driveBackup: {
        enabled:        false,
        email:          null,
        folderId:       null,
        frequency:      'session', // 'session' | 'daily' | 'weekly' | 'monthly'
        lastBackup:     null,      // ISO string
        lastBackupFile: null,
        needsReconnect: false,     // set true when background task can't find token
        backupName:     '',        // custom prefix for backup filenames
      },

      clients: {},
      tagRegistry: [],   // [{ id, name }] — global tag list
      goalRegistry: [],  // C11-01: objetivos propios del entrenador [{ id, name }], como tagRegistry
      metrics: {},       // C11-02: métricas propias del entrenador { [id]: { id, name, unit, kind, better } }; las de serie, en metrics.js
      // { 'banca': 'bench_press_barbell' } — cómo llama cada entrenador a sus
      // ejercicios en un texto pegado (C05-trainer-logging.md §6.3). Clave normalizada.
      exerciseAliases: {},
      customExercises: {},
      blockPresets: [],  // [{ presetId, ...ConditioningBlock sin id }] — frozen copies, device-global
      // { [programId]: 'YYYY-MM-DD' } — el aviso de fin de etapa no se enseña
      // antes de ese día (P08-weeks-model.md §6.1). Local de este móvil: no viaja.
      // Persistido y no en `ui`, que no lo está: un «Una semana más» no puede
      // olvidarse al cerrar la app.
      stageBannerSnooze: {},
      _editSnapshot: null,

      // ── Trainer / client Supabase sync ────────────────────────────────────
      trainerSync: {
        mode:                  null,   // null | 'offline' | 'code' | 'google' | 'apple'
        code:                  null,   // string — trainer recovery code (only when mode === 'code')
        userId:                null,   // Supabase user.id once authenticated
        email:                 null,   // Google/Apple: el correo de la cuenta, para decir cuál es aunque se pierda la sesión
        trainerName:           null,   // string — display name shown to clients on their programs
        lastSeenSessionsCount: {},     // { [clientId]: number } — count when trainer last viewed history
        deletedSlotIds:        [],     // huecos de clientes borrados aquí, pendientes de borrar en el servidor (C09 §3.5)
      },

      // ── Client sync (when user is a client connected to a trainer) ────────
      clientSync: { ...EMPTY_CLIENT_SYNC },

      // Static references (not persisted)
      exerciseLibrary: EXERCISE_LIBRARY,
      // Sin semilla (spec §4.3): `PROGRAMS`/`SESSION_TEMPLATES` metían dos
      // programas de demostración y seis sesiones ajenas en cada instalación —
      // persistidos y viajando en cada backup. Con `owner: 'me'` aparecerían
      // además en "mis programas". `src/data/programs.js` se borró con la app
      // web (sep-2026): al final no lo importaba nadie más. Para una demo,
      // importar un `.fitdata`.
      sessionTemplates: {},
      programs: {},

      // Hydration gate — true once AsyncStorage has been read.
      // NOT persisted. RootNavigator waits for this before rendering.
      _hasHydrated:  false,

      // I04-05: `{ userId }` de la cuenta que pagó y espera a la tienda (null: ninguno). Persistido.
      _proPending: null,
      _initialRoute: 'Main',

      // Guard de reentrada de `refreshTrainerSlots`. NO persistido: si la app
      // muere a mitad de refresco, al arrancar tiene que valer `false` o el
      // refresco quedaria bloqueado para siempre.
      _refreshingSlots: false,
      // Google/Apple perdió la sesión de entrenador: Clientes y Mi cuenta lo avisan (C09 §3.6). No se persiste.
      trainerLoginNeeded: false,

      // External file import — set when the OS opens a .fitdata file via intent.
      // NOT persisted. AppHeader watches this and shows ImportModal when set.
      pendingExternalImport: null,  // { rawContent: string, fileName: string } | null

      // Invitación de cliente (M01-04) — App.js lo pone al llegar
      // forma://join/<código>. NO se persiste. Mientras exista, la hoja del
      // código (Onboarding o Conexión con entrenador) está abierta con él; se
      // borra al cerrarla.
      pendingInviteCode: null,      // 'XK7M-2P4T' | null

      // Recorrido de entrada por caminos (O03 §16.2). SÍ se persiste: matar la
      // app a mitad y reabrir vuelve a la misma pantalla. `null` = no hay recorrido.
      onboardingFlow: null,

      // ══════════════════════════════════════════════════════════════════════
      // PROFILE
      // ══════════════════════════════════════════════════════════════════════

      setProfile: (updates) =>
        set((state) => ({ profile: { ...state.profile, ...updates } })),

      setLanguage: (lang) => {
        set((state) => ({ profile: { ...state.profile, language: lang } }));
        i18n.changeLanguage(lang);
      },

      // Active UI theme (see src/themes.js). Persisted; consumed via useTheme().
      setTheme: (name) => set({ theme: name }),

      // «Visto» de los recorridos y avisos de pantalla (U17-01 §3.1). `?? {}`: los
      // perfiles guardados antes de U17 no traen el campo.
      markTipSeen: (id) =>
        set((s) => (s.profile.tipsSeen?.[id] ? {} : { profile: { ...s.profile, tipsSeen: { ...s.profile.tipsSeen, [id]: true } } })),
      resetTip: (id) =>
        set((s) => {
          if (!s.profile.tipsSeen?.[id]) return {};
          const { [id]: _gone, ...rest } = s.profile.tipsSeen;   // eslint-disable-line no-unused-vars
          return { profile: { ...s.profile, tipsSeen: rest } };
        }),

      setActiveProgram: (programId) =>
        set((state) => ({ profile: { ...state.profile, activeProgramId: programId } })),

      // ══════════════════════════════════════════════════════════════════════
      // ONBOARDING
      // ══════════════════════════════════════════════════════════════════════

      // ── Recorrido de entrada por caminos (O03 §16.2) ───────────────────────
      // `entry`: 'first' (primer arranque) | 'newProgram' (desde la app, §25).
      startOnboardingFlow: ({ entry = 'first' } = {}) => set({ onboardingFlow: newFlow(entry) }),

      // Empuja la pantalla actual al historial (el «atrás») y va a `id`.
      flowGo: (id) => set((s) => {
        const f = s.onboardingFlow;
        return f ? { onboardingFlow: { ...f, history: [...f.history, f.screen], screen: id } } : {};
      }),

      flowBack: () => set((s) => {
        const f = s.onboardingFlow;
        if (!f?.history.length) return {};
        return { onboardingFlow: { ...f, history: f.history.slice(0, -1), screen: f.history[f.history.length - 1] } };
      }),

      // Mezcla lo contestado; nada se borra al volver atrás.
      flowAnswer: (patch) => set((s) => {
        const f = s.onboardingFlow;
        return f ? { onboardingFlow: { ...f, answers: { ...f.answers, ...patch } } } : {};
      }),

      // Una línea de «Listo» ({ key, ok, label }); sustituye a la de su `key`.
      flowDone: (item) => set((s) => {
        const f = s.onboardingFlow;
        if (!f) return {};
        const done = f.done.some((d) => d.key === item.key)
          ? f.done.map((d) => (d.key === item.key ? item : d))
          : [...f.done, item];
        return { onboardingFlow: { ...f, done } };
      }),

      // «Ir a la app» y cualquier salida temprana: marca el onboarding como hecho
      // (sin esto, quien acaba sin programa volvería a él en cada arranque), cierra
      // el recorrido y va a Main. Desde la app («Nuevo programa», §25.4.6) no toca
      // esas marcas y no desconecta a nadie: quien tenía entrenador ya decidió
      // desconectarse antes de empezar (R1, E67). `back`: cierra con la flecha, a
      // la pestaña de donde vino.
      finishOnboardingFlow: ({ back = false } = {}) => {
        const f = get().onboardingFlow;
        if (f?.entry === 'newProgram') {
          set({ onboardingFlow: null });
        } else {
          set((s) => ({
            onboardingFlow: null,
            profile: { ...s.profile, setupComplete: true, onboardingCompleted: true },
          }));
        }
        if (back) { if (navigationRef.isReady()) navigationRef.goBack(); }
        else navigateTo(f?.entry !== 'newProgram' && entryTab(get().profile) === 'Clients' ? 'clients' : 'home');
      },

      // `archetypeId`: la plantilla que el usuario eligió en la pantalla de
      // propuestas (O02-onboarding-proposals.md §3.3). Sin él, la primera del
      // ranking — que es lo que hacía el onboarding antiguo y lo que sigue
      // haciendo cualquier llamada que no ofrezca elección.
      generateAndActivateProgram: async (answers, archetypeId = null) => {
        const normalizedAnswers = normalizeOnboardingAnswers(answers);

        // El ranking puntúa TODO el catálogo sin filtrar nada
        // (P04-program-templates.md §7): siempre hay plantilla, así que no hay
        // rama alternativa. Un catálogo vacío revienta aquí, y es lo que se
        // quiere: el generador procedural que hacía de relleno se retiró en
        // U01-rediseno.md §4 porque lo único que conseguía era que un catálogo
        // roto pasara desapercibido.
        const ranked = rankArchetypes(normalizedAnswers);
        const archetype = (archetypeId
          && ranked.find((r) => r.archetype.id === archetypeId)?.archetype)
          ?? ranked[0].archetype;
        const { program, sessionTemplates, phases } = adaptArchetype(archetype, normalizedAnswers);

        set((s) => ({
          programs: { ...s.programs, [program.id]: program },
          sessionTemplates: { ...s.sessionTemplates, ...sessionTemplates },
          profile: {
            ...s.profile,
            activeProgramId: program.id,
            // Normalizadas, no crudas: el snapshot se usa para regenerar, y
            // 'bodyweight' como id de equipo no significa nada para el motor.
            onboardingAnswers: normalizedAnswers,
            onboardingCompleted: true,
          },
          ui: { ...s.ui, view: 'home' },
        }));

        // Fases 2..N de la plantilla (P04-program-templates.md §6.2). La primera ya
        // es la etapa base. `sourceStageIdx: 0` porque los deltas son absolutos
        // contra la base, no acumulativos (P06-stage-planner.md §2.4).
        for (const phase of (phases ?? []).slice(1)) {
          get().addStageToProgram(program.id, {
            rx: phase.rx,
            name: phase.name,
            durationWeeks: phase.durationWeeks,
            sourceStageIdx: 0,
          });
        }

        // Return program so caller can show a preview before navigating
        const finalProgram = get().programs[program.id];
        return { program: finalProgram, sessionTemplates: get().sessionTemplates, phases };
      },

      /**
       * Una plantilla del catálogo hecha programa de un cliente (O03 §7.7): con las
       * respuestas por defecto de la plantilla (sus días, su objetivo, nivel
       * intermedio y el material de gimnasio) y sus fases, como
       * `generateAndActivateProgram`, pero del cliente (`owner`) y SIN tocar el
       * perfil ni el programa activo del entrenador. No lo asigna: eso es
       * `setClientActiveProgram`. Devuelve el id, o null (cliente congelado).
       */
      generateProgramForClient: (clientId, archetypeId) => {
        if (get().isClientFrozen(clientId)) return get()._paywall('frozen', clientId);
        const archetype = ARCHETYPES.find((a) => a.id === archetypeId);
        if (!archetype) return null;
        const answers = normalizeOnboardingAnswers({
          level: 'intermediate', goal: archetype.goal, discipline: archetype.discipline,
          daysPerWeek: archetype.days.length, equipment: EQUIP_PRESETS.gym, limitations: ['none'],
        });
        const { program, sessionTemplates, phases } = adaptArchetype(archetype, answers);
        set((s) => ({
          programs: { ...s.programs, [program.id]: { ...program, owner: clientId, kind: 'program' } },
          sessionTemplates: { ...s.sessionTemplates, ...sessionTemplates },
        }));
        for (const phase of (phases ?? []).slice(1)) {
          get().addStageToProgram(program.id, {
            rx: phase.rx, name: phase.name, durationWeeks: phase.durationWeeks, sourceStageIdx: 0,
          });
        }
        return program.id;
      },

      archiveProgram: (programId, clearHistory = false) => {
        const { programs, profile } = get();
        const program = programs[programId];
        if (!program) return;
        const templateIds = programTemplateIds(program);
        const wasActive = profile.activeProgramId === programId;
        set((s) => ({
          programs: {
            ...s.programs,
            [programId]: { ...program, status: 'archived', archivedAt: new Date().toISOString().split('T')[0] },
          },
          workoutLog: clearHistory
            ? s.workoutLog.filter((e) => !templateIds.has(e.sessionTemplateId))
            : s.workoutLog,
          profile: wasActive ? { ...s.profile, activeProgramId: null } : s.profile,
        }));
      },

      archiveActiveProgram: () => {
        const { profile } = get();
        if (!profile.activeProgramId) return;
        get().archiveProgram(profile.activeProgramId, false);
      },

      restoreProgram: (programId) => {
        const { programs, profile } = get();
        const program = programs[programId];
        if (!program) return;
        const updated = { ...programs };
        if (profile.activeProgramId && profile.activeProgramId !== programId) {
          updated[profile.activeProgramId] = {
            ...updated[profile.activeProgramId],
            status: 'archived',
            archivedAt: new Date().toISOString().split('T')[0],
          };
        }
        // Sin tocar el dueño: restaurar es cambiar de estado, no de propiedad.
        // El `mode: 'personal'` que había aquí le robaba el programa a su
        // cliente, y lo único que lo impedía era un filtro de la pantalla.
        updated[programId] = { ...program, status: 'active', archivedAt: null };
        set((s) => ({
          programs: updated,
          profile: { ...s.profile, activeProgramId: programId, onboardingCompleted: true },
          ui: { ...s.ui, view: 'home' },
        }));
        get().navigate('home');
      },

      deleteProgram: (programId, deleteHistory = false) => {
        set((s) => purgeProgram(s, programId, { deleteHistory }));
      },

      // ══════════════════════════════════════════════════════════════════════
      // CLIENTS (PRO)
      // ══════════════════════════════════════════════════════════════════════

      /**
       * Un cliente nace SIEMPRE `local` (sin hueco), con o sin cuenta y con o sin
       * red; la subida (`uploadLocalClients`, §5) le crea el hueco sin código.
       * `withApp`: va a entrenar con la app, así que, creado, se le invita
       * (hueco + código) en la misma llamada, con la plaza reservada (E42) hasta
       * el final. Si invitar falla, el cliente queda creado y se avisa.
       */
      // `fields` (C11-01): lo demás del alta, en el mismo `set` que crea la ficha, así la subida ya lo lleva.
      createClient: async (name, { withApp = false, fields = {} } = {}) => {
        if (!get().profile.isPro) {
          const reason = clientLimitReason([...Object.values(_planClients(get())), withApp ? NEW_WITH_APP : NO_SLOT]);
          if (reason) return get()._paywall(reason);
        }
        const id = generateId('client');
        const { trainerSync } = get();
        const cloud = withApp && trainerSync.mode !== 'offline' && trainerSync.mode !== null && !!trainerSync.userId;
        const clientBase = {
          id, name: name.trim(),
          createdAt: new Date().toISOString().split('T')[0],
          activeProgramId: null,
          fullName: '', phone: '', email: '', notes: '',
          bodyWeight: [], billing: [], status: 'active',
          ...NO_SLOT,       // `local`: sin hueco todavía (C10-01)
          // Color de identidad: el menos usado (C08 §3.3). Se guarda para que
          // borrar a otro no se lo cambie.
          color: nextIdentityColor(Object.values(get().clients)),
          ...fields,
        };

        // E42: la plaza se reserva en el mismo `set` que crea la ficha, antes del await.
        set((s) => ({
          clients: { ...s.clients, [id]: clientBase },
          ...(cloud ? { ui: { ...s.ui, linking: { ...s.ui.linking, [id]: true } } } : {}),
        }));

        // Con cuenta y sin app, sube en silencio en cuanto hay red (§5). Sin esperar: el cliente ya existe.
        if (!cloud && trainerSync.userId) get().uploadLocalClients();

        // Solo con app, y solo si el entrenador está en la nube.
        if (cloud) {
          try {
            await get()._inviteClient(id);
          } catch (err) {
            // El cliente queda creado (`local` o `none`), sin código. Se dice, para que no
            // espere uno que no existe: «Pasar a la app» lo genera después.
            console.warn('[createClient] invitation failed:', err.message);
            get().showToast(i18n.t('clients.slotCreateError'), 3000, 'error');
          } finally {
            set((s) => _clearLinking(s, id));
          }
        }

        return id;
      },

      updateClientInfo: (clientId, fields) => {
        if (get()._isReadOnlyClient(clientId)) return;
        set((s) => patchClient(s, clientId, fields));
      },

      // ── Plan gratis (M01 §4) ──────────────────────────────────────────────
      // La regla vive en `src/utils/freePlan.js`; aquí, la puerta de cada acción.
      // Las de crear/asignar abren el paywall y devuelven null; las de
      // sincronizar lanzan (§4.5), porque sus llamadas automáticas ya son
      // silenciosas y la manual enseña el mensaje.

      /** Sin Pro y fuera de los que caben (§4.5). */
      isClientFrozen: (clientId) => {
        const { profile, clients } = get();
        return !!clients[clientId] && isClientFrozenRule({ isPro: profile.isPro, clients: _planClients(get()), freeClientIds: profile.freeClientIds }, clientId);
      },

      _assertNotFrozen: (clientId) => {
        if (get().isClientFrozen(clientId)) throw Object.assign(new Error(i18n.t('paywall.frozenError')), { code: 'FROZEN' });
      },

      /** ¿El programa o la sesión `id` es de un cliente congelado? Lo de entreno no se escribe (E43, R-E2). */
      _isFrozenOwned: (id) => {
        const { programs, sessionTemplates } = get();
        const owner = (programs[id] ?? sessionTemplates[id])?.owner ?? programs[sessionTemplates[id]?.programId]?.owner;
        return !!owner && owner !== 'me' && get().isClientFrozen(owner);
      },

      /** Ya tiene las que da el plan: no puede crear otra. */
      _templateLimitReached: (kind) => !get().profile.isPro && templateCounts(get())[kind] >= FREE[kind],

      /** Abre la hoja de límite con su motivo (M04-02); devuelve null para que la acción salga con él. */
      _paywall: (reason, clientId = null) => {
        set((s) => ({ ui: { ...s.ui, limitReason: reason, limitClientId: clientId } }));
        return null;
      },

      closeLimit: () => set((s) => ({ ui: { ...s.ui, limitReason: null, limitClientId: null } })),

      /** «Hazte PRO» de la hoja de límite: la cierra y abre el paywall con el mismo motivo. */
      limitToPaywall: () => set((s) => ({
        ui: { ...s.ui, limitReason: null, limitClientId: null, paywallReason: s.ui.limitReason },
      })),

      /** Abre el paywall directo, a propósito, sin hoja de límite. */
      openPaywall: (reason) => set((s) => ({ ui: { ...s.ui, paywallReason: reason } })),

      closePaywall: () => set((s) => ({ ui: { ...s.ui, paywallReason: null } })),

      /**
       * Solo añade: lo ya elegido no se suelta (si no, se rota y se acaba
       * llevando a todos). Se limpia al volver a Pro, en el suscriptor de abajo.
       */
      setFreeClientIds: (ids) => set((s) => {
        const plan = _planClients(s);
        const locked = lockedClientIds(plan, s.profile.freeClientIds);
        const merged = [...new Set([...locked, ...ids])];
        // Lo que no cabe no se guarda: si no, la elección dejaría de ser válida
        // y todo volvería a congelarse.
        if (!fitsFree(merged.map((id) => plan[id]).filter(Boolean))) return {};
        return { profile: { ...s.profile, freeClientIds: merged } };
      }),

      // ── Objetivos propios (C11-01 §3.5) ───────────────────────────────────
      createGoal: (name) => {
        const id = generateId('goal');
        set((s) => ({ goalRegistry: [...(s.goalRegistry ?? []), { id, name: name.trim() }] }));
        return id;
      },

      // Como renameTag / deleteTag (C11-06 §8.6). Los clientes guardan el id:
      // renombrar no los toca; borrar se lo quita a los que lo tenían.
      renameGoal: (id, name) => {
        set((s) => ({ goalRegistry: (s.goalRegistry ?? []).map((g) => (g.id === id ? { ...g, name: name.trim() } : g)) }));
      },

      deleteGoal: (id) => {
        set((s) => ({
          goalRegistry: (s.goalRegistry ?? []).filter((g) => g.id !== id),
          clients: Object.fromEntries(Object.entries(s.clients).map(([cid, c]) => [
            cid, c.profile?.goal === id ? { ...c, profile: { ...c.profile, goal: null } } : c,
          ])),
        }));
      },

      // ── Tag registry ──────────────────────────────────────────────────────
      createTag: (name) => {
        const id = generateId('tag');
        set((s) => ({ tagRegistry: [...s.tagRegistry, { id, name: name.trim() }] }));
        return id;
      },

      renameTag: (id, name) => {
        set((s) => ({
          tagRegistry: s.tagRegistry.map((t) => t.id === id ? { ...t, name: name.trim() } : t),
        }));
      },

      deleteTag: (id) => {
        set((s) => ({
          tagRegistry: s.tagRegistry.filter((t) => t.id !== id),
          clients: Object.fromEntries(
            Object.entries(s.clients).map(([cid, c]) => [
              cid,
              { ...c, tags: (c.tags ?? []).filter((tid) => tid !== id) },
            ])
          ),
        }));
      },

      /**
       * Borra al cliente aquí al momento y su hueco del servidor en cuanto se
       * pueda (C09 §3.5). El hueco queda apuntado en `trainerSync.deletedSlotIds`
       * hasta que el servidor confirma el borrado: antes, sin red, el borrado
       * se perdía y el siguiente refresco lo resucitaba como cliente nuevo, con
       * el código aún válido. Con `slotGone` el hueco ya no existe (lo borró el
       * otro móvil del entrenador): no se apunta, no hay nada que borrar allí.
       * Con `undo` (C10-07, la pantalla de Clientes) el borrado se puede deshacer
       * 5 s: se guarda una foto en memoria, sale el toast «Deshacer» y el hueco
       * solo se apunta al irse el toast (`_commitClientDeletion`). Sin `undo`
       * (el refresco que borra lo de otro móvil) es el de siempre.
       * Devuelve la promesa del intento (no lanza).
       */
      deleteClient: (clientId, { slotGone = false, undo = false } = {}) => {
        const before = get();
        const client = before.clients[clientId];
        if (client?.slotId && !slotGone && !undo) {
          set((s) => ({
            trainerSync: {
              ...s.trainerSync,
              deletedSlotIds: [...new Set([...(s.trainerSync.deletedSlotIds ?? []), client.slotId])],
            },
          }));
        }
        set((s) => {
          // Purga en cadena: cada una sobre el resultado de la anterior, que es
          // como compone `purgeProgram`.
          let acc = s;
          programsOf(s.programs, clientId).forEach((p) => {
            acc = { ...acc, ...purgeProgram(acc, p.id, { deleteHistory: true }) };
          });
          const clients    = { ...acc.clients };    delete clients[clientId];
          const clientLogs = { ...acc.clientLogs }; delete clientLogs[clientId];
          // Sus sesiones libres no cuelgan de ningún programa: se van por `owner`.
          const sessionTemplates = Object.fromEntries(
            Object.entries(acc.sessionTemplates).filter(([, tpl]) => tpl.programId || tpl.owner !== clientId),
          );
          // El `workoutLog` personal ya no se filtra aquí: las entradas de un
          // cliente viven en `clientLogs`, y las suyas se van con su bucket.
          return {
            programs: acc.programs,
            sessionTemplates,
            clients, clientLogs,
          };
        });
        if (undo && client) {
          const after = get();
          // Lo que el borrado quitó, entrada a entrada: Deshacer no pisa lo que se cambie en esos segundos.
          const lost = (a, b) => Object.fromEntries(Object.entries(a).filter(([k]) => !(k in b)));
          _undoableDeletes.set(clientId, {
            client,
            log:       before.clientLogs[clientId],
            programs:  lost(before.programs, after.programs),
            templates: lost(before.sessionTemplates, after.sessionTemplates),
            free:      (before.profile.freeClientIds ?? []).indexOf(clientId),
            timer:     setTimeout(() => get()._commitClientDeletion(clientId), UNDO_DELETE_MS),
          });
          get().showToast(i18n.t('clients.toastClientDeleted', { name: client.name }), UNDO_DELETE_MS, 'neutral', {
            label: i18n.t('editor.toastUndo'),
            onPress: () => get()._undoClientDeletion(clientId),
          });
          return Promise.resolve();
        }
        return get()._flushDeletedSlots();
      },

      /** Deshacer (C10-07): devuelve la foto tal cual. El servidor no se enteró: nada más que hacer. */
      _undoClientDeletion: (clientId) => {
        const snap = _undoableDeletes.get(clientId);
        if (!snap) return;
        clearTimeout(snap.timer);
        _undoableDeletes.delete(clientId);
        set((s) => {
          const free = s.profile.freeClientIds ?? [];
          return {
            clients:          { ...s.clients, [clientId]: snap.client },
            programs:         { ...s.programs, ...snap.programs },
            sessionTemplates: { ...s.sessionTemplates, ...snap.templates },
            ...(snap.log ? { clientLogs: { ...s.clientLogs, [clientId]: snap.log } } : {}),
            ...(snap.free >= 0 && !free.includes(clientId)
              ? { profile: { ...s.profile, freeClientIds: [...free.slice(0, snap.free), clientId, ...free.slice(snap.free)] } }
              : {}),
          };
        });
      },

      /** Se fue el toast (C10-07): ahora sí, el hueco (si lo tenía) se apunta y se borra en el servidor. */
      _commitClientDeletion: (clientId) => {
        const snap = _undoableDeletes.get(clientId);
        if (!snap) return;
        _undoableDeletes.delete(clientId);
        const slotId = snap.client.slotId;
        if (!slotId) return;     // ficha `local`: no hay nada en el servidor
        set((s) => ({
          trainerSync: { ...s.trainerSync, deletedSlotIds: [...new Set([...(s.trainerSync.deletedSlotIds ?? []), slotId])] },
        }));
        return get()._flushDeletedSlots();
      },

      /**
       * Borra en el servidor los huecos de clientes ya borrados aquí. Uno se
       * olvida solo cuando el servidor dice que lo ha borrado: si contesta que
       * no es de esta cuenta (es de la anterior), se guarda para cuando se
       * vuelva a ella.
       * ponytail: la lista solo crece con huecos de otra cuenta que nunca se
       * vuelve a abrir; son unos pocos ids.
       */
      _flushDeletedSlots: async () => {
        const { trainerSync } = get();
        const pending = trainerSync.deletedSlotIds ?? [];
        if (!pending.length || !trainerSync.userId) return;
        try {
          await _ensureTrainerSession(trainerSync);
          for (const slotId of pending) {
            if (await deleteClientSlot(slotId)) {
              set((s) => ({
                trainerSync: { ...s.trainerSync, deletedSlotIds: (s.trainerSync.deletedSlotIds ?? []).filter((x) => x !== slotId) },
              }));
            }
          }
        } catch (err) {
          console.warn('[deleteClient] el hueco se borrará en el próximo refresco:', err.message);
        }
      },

      renameClient: (clientId, name) => {
        set((s) => patchClient(s, clientId, { name: name.trim() }));
      },

      setClientActiveProgram: (clientId, programId) => {
        if (get()._isReadOnlyClient(clientId)) return;
        if (programId !== null && get().isClientFrozen(clientId)) return get()._paywall('frozen', clientId);
        // Assigning makes the program active (archiving the previous one) and
        // marks it dirty so the trainer pushes it. Deassigning clears both.
        set((s) => patchClient(s, clientId, (c) => (
          programId === null ? deassignProgram(c) : assignActiveProgram(c, programId)
        )));
      },

      /**
       * Recomputes programDirty for every client that has this program as their
       * active one and a sync slot: dirty means "what I would upload now differs
       * from what I last uploaded" (C04-qa-sep-conexion.md §5). Safe to call on
       * every editor exit — leaving without changes, or undoing them, stays
       * clean. A client never uploaded to (no stored signature) is dirty.
       */
      markProgramDirtyForClients: (programId) => {
        const sig = get()._programSig(programId);
        set((s) => {
          const updated = {};
          Object.entries(s.clients).forEach(([cid, c]) => {
            if (c.activeProgramId === programId && c.slotId) {
              const programDirty = sig !== c.programUploadedSig;
              if (programDirty !== !!c.programDirty) updated[cid] = { ...c, programDirty };
            }
          });
          return Object.keys(updated).length > 0
            ? { clients: { ...s.clients, ...updated } }
            : {};
        });
      },

      addClientBilling: (clientId, entry) => {
        if (get()._isReadOnlyClient(clientId)) return;
        const id = generateId('bill');
        set((s) => patchClient(s, clientId, (c) => ({
          billing: [{ id, ...entry, status: entry.status ?? 'pending' }, ...(c.billing ?? [])],
        })));
      },

      updateClientBillingStatus: (clientId, billingId, status) => {
        if (get()._isReadOnlyClient(clientId)) return;
        set((s) => patchClient(s, clientId, (c) => ({
          billing: (c.billing ?? []).map((b) => (b.id === billingId ? { ...b, status } : b)),
        })));
      },

      removeClientBilling: (clientId, billingId) => {
        if (get()._isReadOnlyClient(clientId)) return;
        set((s) => patchClient(s, clientId, (c) => ({
          billing: (c.billing ?? []).filter((b) => b.id !== billingId),
        })));
      },

      addClientBodyWeight: (clientId, date, weight) => {
        if (get()._isReadOnlyClient(clientId)) return;
        const client = get().clients[clientId];
        if (!client) return;
        const existing = (client.bodyWeight ?? []).filter((e) => e.date !== date);
        const sorted = [...existing, { date, weight: parseFloat(weight) }]
          .sort((a, b) => a.date.localeCompare(b.date));
        set((s) => patchClient(s, clientId, { bodyWeight: sorted }));
      },

      // ── Medidas y tests (C11-02) ─────────────────────────────────────────
      createMetric: ({ name, unit, better = null }) => {
        const id = generateId('metric');
        set((s) => ({ metrics: { ...s.metrics, [id]: { id, name: name.trim(), unit, kind: 'test', better } } }));
        return id;
      },

      setClientMetricIds: (clientId, ids) => {
        if (get()._isReadOnlyClient(clientId)) return;
        set((s) => patchClient(s, clientId, { metricIds: ids }));
      },

      /** `values`: `{ [metricId]: número métrico }` del día `date`; pisa los de ese día. */
      addClientMeasures: (clientId, date, values) => {
        if (get()._isReadOnlyClient(clientId) || !Object.keys(values).length) return;
        set((s) => patchClient(s, clientId, (c) => ({ measures: withMeasures(c.measures, date, values) })));
      },

      removeClientMeasure: (clientId, date, metricId) => {
        if (get()._isReadOnlyClient(clientId)) return;
        set((s) => patchClient(s, clientId, (c) => ({ measures: withoutMeasure(c.measures, date, metricId) })));
      },

      removeClientBodyWeight: (clientId, date) => {
        if (get()._isReadOnlyClient(clientId)) return;
        const client = get().clients[clientId];
        if (!client) return;
        set((s) => patchClient(s, clientId, (c) => ({
          bodyWeight: (c.bodyWeight ?? []).filter((e) => e.date !== date),
        })));
      },

      // Mobile: receives parsedData (already parsed JSON) + mode string
      // `restore`: solo lo usa `_recoverSlotProgram`. Bajar del hueco el programa
      // que ya era del entrenador no es «recibir» de un congelado (E39).
      importForClient: (clientId, parsedData, mode, { restore = false } = {}) => {
        if (!restore && get().isClientFrozen(clientId)) return get()._paywall('frozen', clientId);
        let data = parsedData;
        // Un fichero de una versión anterior trae los ids de antes de juntar
        // los ejercicios repetidos (P09-exercise-variants.md §3.3).
        migrateExerciseRefs(data, get().getEffectiveLibrary());
        // Y lo que pide cada ejercicio, en filas (P24-03): un móvil sin actualizar sube la forma vieja.
        data = { ...data, ...migratePersistedExConfigs(data, get().getEffectiveLibrary()) };
        const client = get().clients[clientId];
        if (!client) return;

        // Collision-safe identity: if the file's program id already belongs to
        // ANOTHER client (or to the trainer), re-ID everything so two clients
        // never share one program object. Same-client matches keep their ids —
        // that's the update flow, and preserves template↔history linkage.
        if (data.program) {
          const existing = get().programs[data.program.id];
          const collides = existing && existing.owner !== clientId;
          if (collides) data = reidProgramFile(data);
        }

        // 'replace'     → incoming program becomes the client's ACTIVE program
        //                 (el anterior sigue siendo suyo, sólo pierde el activo).
        //                 Works even when the incoming id differs from the active.
        // 'replace_log' → same, plus merges the file's sessions into the log.
        if (mode === 'replace' || mode === 'replace_log') {
          if (!data.program) { get().showToast(i18n.t('clients.assign.noProgramInFile'), 2200, 'error'); return; }
          const programId = data.program.id;
          set((s) => ({
            programs: {
              ...s.programs,
              // La segunda puerta de entrada de programas de fuera: normaliza
              // (v1/v2 → owner/kind, y etapas) y reasigna el dueño.
              [programId]: { ...normalizeIncomingProgram(data.program), owner: clientId, kind: 'program' },
            },
            sessionTemplates: mergeFileSessions(s.sessionTemplates, data),
            // Solo rellena huecos: un ejercicio que ya está aquí es el mío (los que
            // le asigné viajan con su mismo id) y el del fichero no lo pisa.
            customExercises: { ...(data.customExercises ?? {}), ...s.customExercises },
            // Incoming program becomes active; the previous active is archived.
            ...patchClient(s, clientId, (c) => assignActiveProgram(c, programId)),
          }));
          // Entries from a client file belong to that client's log, not the trainer's
          if (mode === 'replace_log' && data.workoutLog?.length) {
            set((s) => ({
              clientLogs: {
                ...s.clientLogs,
                [clientId]: mergeClientLog(s.clientLogs[clientId], data.workoutLog, { programs: s.programs }),
              },
            }));
          }
          get().showToast(i18n.t(mode === 'replace_log' ? 'storeToasts.programLogUpdated' : 'storeToasts.programUpdated'));
        } else if (mode === 'merge_log') {
          const existing   = get().clientLogs[clientId] ?? [];
          const merged     = mergeClientLog(existing, data.workoutLog, { programs: get().programs });
          const newCount   = merged.length - existing.length;
          set((s) => ({
            clientLogs: { ...s.clientLogs, [clientId]: merged },
            sessionTemplates: mergeFileSessions(s.sessionTemplates, data),
          }));
          get().showToast(i18n.t('storeToasts.sessionsImported', { count: newCount }));
        }
      },

      // `openEditor: false`: crea el programa sin abrir el editor (lo usa el
      // constructor guiado del recorrido de entrada, O03-02, que sigue en su pantalla).
      createProgramForClient: (clientId, numSessions, programName, durationWeeks = null, { openEditor = true } = {}) => {
        if (get().isClientFrozen(clientId)) return get()._paywall('frozen', clientId);
        const programId = generateId('prog');
        const labels    = ['A', 'B', 'C', 'D', 'E', 'F'];
        const colorList = ['var(--day1)', 'var(--day2)', 'var(--day3)', 'var(--day4)', 'var(--day5)', 'var(--day6)'];
        const newTemplates = {};
        const programDays  = [];

        for (let i = 0; i < numSessions; i++) {
          const templateId = generateId('tpl');
          const label = labels[i] ?? String(i + 1);
          newTemplates[templateId] = {
            id: templateId, programId,
            label, name: `Sesión ${label}`,
            emphasis: '', color: colorList[i % colorList.length],
            exercises: [],
          };
          programDays.push({ sessionTemplateId: templateId, label });
        }

        const program = withStages(
          {
            id: programId, name: programName.trim(), owner: clientId, kind: 'program',
            type: 'primary', status: 'active',
            createdAt: new Date().toISOString().split('T')[0],
            currentWeek: 1,
          },
          [{ id: generateId('stage'), name: 'Etapa 1', durationWeeks, days: programDays }],
          0,
        );

        set((s) => ({
          programs: { ...s.programs, [programId]: program },
          sessionTemplates: { ...s.sessionTemplates, ...newTemplates },
          // Sin lista que mantener: el programa es del cliente por su `owner`.
          ...(openEditor ? { ui: { ...s.ui, _editingProgramId: programId } } : {}),
        }));
        if (openEditor) get().navigate('programEditor');
        return programId;
      },

      // ══════════════════════════════════════════════════════════════════════
      // PROGRAM EDITOR
      // ══════════════════════════════════════════════════════════════════════

      getEffectiveTemplate: (templateId) => {
        // Se conserva el nombre a propósito: es la costura por la que pasaron
        // los ~50 llamantes cuando había dos diccionarios, y ninguno cambió al
        // fusionarlos.
        return get().sessionTemplates[templateId];
      },

      addCustomExercise: (exerciseDef) => {
        set((s) => ({
          customExercises: { ...s.customExercises, [exerciseDef.id]: exerciseDef },
        }));
      },

      deleteCustomExercise: (exerciseId) => {
        set((s) => {
          const next = { ...s.customExercises };
          delete next[exerciseId];
          return { customExercises: next };
        });
      },

      getEffectiveLibrary: () => {
        const { exerciseLibrary, customExercises } = get();
        return { ...exerciseLibrary, ...customExercises };
      },

      // Foto de lo que el editor puede tocar, para poder revertirla al cancelar.
      // Acotada al programa que se edita: clonar los N programas del entrenador
      // en cada apertura costaba un bloqueo del hilo JS proporcional a su base, y
      // restaurarlos todos devolvía atrás los que el editor nunca tocó.
      // `sessionTemplates` sí va entero: el editor crea, borra y renombra
      // plantillas, y reconstruir por ids qué entra y qué sale cuesta más de lo
      // que ahorra. Nadie más las escribe mientras el editor está encima salvo
      // `importData`, que invalida la foto (fallo 12).
      beginEditSession: (programId) => {
        const { programs, sessionTemplates } = get();
        const program = programs[programId];
        if (!program) { set({ _editSnapshot: null }); return; }
        set({
          _editSnapshot: {
            programId,
            program:          JSON.parse(JSON.stringify(program)),
            sessionTemplates: JSON.parse(JSON.stringify(sessionTemplates)),
          },
        });
      },

      updateExerciseParams: (templateId, exerciseId, updates) => {
        if (get()._isFrozenOwned(templateId)) return get()._paywall('frozen');
        const template = get().getEffectiveTemplate(templateId);
        if (!template) return;
        const current = template.exercises.find((ex) => ex.exerciseId === exerciseId);
        const updatedExercises = template.exercises.map((ex) =>
          ex.exerciseId === exerciseId ? { ...ex, ...updates } : ex
        );

        // Linked instances (same exerciseId + linkGroup elsewhere in the
        // program) receive the same config update. Group membership itself
        // (linkGroup) never propagates.
        const group = 'linkGroup' in updates ? updates.linkGroup : current?.linkGroup;
        const sibUpdates = { ...updates };
        delete sibUpdates.linkGroup;
        let siblingIds = [];
        if (group && Object.keys(sibUpdates).length) {
          const program = get().programs[template.programId];
          siblingIds = linkGroupTemplateIds(program, exerciseId, group, get().getEffectiveTemplate)
            .filter((tid) => tid !== templateId);
        }

        set((s) => {
          const next = {
            ...s.sessionTemplates,
            [templateId]: { ...template, exercises: updatedExercises },
          };
          for (const tid of siblingIds) {
            const tpl = s.sessionTemplates[tid];
            const sibEx = tpl?.exercises?.find((ex) => ex.exerciseId === exerciseId);
            if (!tpl || !sibEx) continue;
            const merged = { ...sibEx, ...sibUpdates };
            // Escribir sólo lo que cambia: un hermano intacto no tiene por qué
            // volverse un objeto nuevo y repintar a quien lo mire.
            if (JSON.stringify(merged) === JSON.stringify(sibEx)) continue;
            next[tid] = {
              ...tpl,
              exercises: tpl.exercises.map((ex) => ex.exerciseId === exerciseId ? merged : ex),
            };
          }
          // P24-16 (§19.4): el 1RM fijo es uno por ejercicio en el programa. Se
          // copia entero a las demás sesiones con ese ejercicio en % y 1RM fijo.
          if (updates.oneRm?.kind === 'fixed') {
            for (const tid of programTemplateIds(get().programs[template.programId])) {
              const tpl = next[tid];
              const ex = tid !== templateId && tpl?.exercises?.find((e) => e.exerciseId === exerciseId);
              if (!ex || ex.mode !== 'pct' || ex.oneRm?.kind !== 'fixed'
                || JSON.stringify(ex.oneRm) === JSON.stringify(updates.oneRm)) continue;
              next[tid] = {
                ...tpl,
                exercises: tpl.exercises.map((e) => e.exerciseId === exerciseId ? { ...e, oneRm: updates.oneRm } : e),
              };
            }
          }
          return { sessionTemplates: next };
        });
      },

      // Joins/leaves a link group. Joining a group with existing members
      // adopts the group's config (the group is the source of truth).
      // Pass '__new__' to create a fresh group, null to unlink.
      setExerciseLinkGroup: (templateId, exerciseId, groupId) => {
        const getTpl = get().getEffectiveTemplate;
        const template = getTpl(templateId);
        if (!template) return null;
        const gid = groupId === '__new__' ? generateId('lnk') : (groupId ?? null);

        let updates = { linkGroup: gid };
        if (gid) {
          const program = get().programs[template.programId];
          const memberTid = linkGroupTemplateIds(program, exerciseId, gid, getTpl)
            .find((tid) => tid !== templateId);
          const canonical = memberTid
            ? getTpl(memberTid)?.exercises?.find((e) => e.exerciseId === exerciseId)
            : null;
          if (canonical) updates = { ...pickLinkedConfig(canonical), linkGroup: gid };
        }
        get().updateExerciseParams(templateId, exerciseId, updates);
        return gid;
      },

      /**
       * ¿A qué ejercicio lleva un cambio de identidad (unilateral / ejercicio
       * aparte) y se puede hacer? No se puede si el resultado ya está en la
       * sesión o en otra de su grupo vinculado: una sesión no admite el mismo
       * ejercicio dos veces (P09-exercise-variants.md §6.5).
       * `target` = `{ root, uni, variant }` (exerciseIdentity).
       */
      identityCheck: (templateId, exerciseId, target) => {
        const lib = get().getEffectiveLibrary();
        const { id, def } = compose(target, lib);
        const tpl = get().getEffectiveTemplate(templateId);
        const ex  = tpl?.exercises?.find((e) => e.exerciseId === exerciseId);
        const linked = ex?.linkGroup
          ? linkGroupTemplateIds(get().programs[tpl.programId], exerciseId, ex.linkGroup, get().getEffectiveTemplate)
          : [];
        const tids = [...new Set([templateId, ...linked])];
        const where = id === exerciseId ? null : tids.find((tid) =>
          get().getEffectiveTemplate(tid)?.exercises?.some((e) => e.exerciseId === id));
        return {
          id, def, tids,
          name:    (def ?? lib[id])?.name ?? id,
          blocked: !!where,
          linked:  !!where && where !== templateId,
        };
      },

      /**
       * Cambia el ejercicio por su versión unilateral o «aparte» en la sesión y
       * en todo su grupo vinculado, conservando la configuración. Un derivado
       * que no existía se guarda en `customExercises`. Devuelve `{ id }`, o
       * `{ blocked: true }` sin tocar nada.
       */
      changeExerciseIdentity: (templateId, exerciseId, target) => {
        const check = get().identityCheck(templateId, exerciseId, target);
        if (check.blocked) return { blocked: true, name: check.name };
        if (check.id === exerciseId) return { id: exerciseId };
        const newDef = check.def ?? get().getEffectiveLibrary()[check.id];
        const fixed  = isEmptyVariant(target.variant) ? null : target.variant;
        set((s) => {
          const sessionTemplates = { ...s.sessionTemplates };
          for (const tid of check.tids) {
            const tpl = get().getEffectiveTemplate(tid);
            if (!tpl) continue;
            sessionTemplates[tid] = {
              ...tpl,
              exercises: tpl.exercises.map((ex) => {
                if (ex.exerciseId !== exerciseId) return ex;
                const next = { ...ex, exerciseId: check.id, progressionOverride: null };
                // Aparte: la variante es la fija. Si no, la que había, limpia
                // contra el ejercicio nuevo (una mano no tiene anchura).
                const variant = fixed ?? cleanVariant(ex.variant, newDef);
                if (variant) next.variant = { ...variant }; else delete next.variant;
                delete next.isUnilateral;
                return next;
              }),
            };
          }
          return {
            sessionTemplates,
            ...(check.def ? { customExercises: { ...s.customExercises, [check.id]: check.def } } : {}),
          };
        });
        return { id: check.id };
      },

      replaceExercise: (templateId, oldExerciseId, newExerciseId) => {
        const template = get().getEffectiveTemplate(templateId);
        if (!template) return;
        // Misma invariante que `addExercise`: sustituir A por uno que ya está en
        // la sesión también creaba el duplicado (fallo 15). El barrido original
        // no lo contaba.
        if (template.exercises.some((ex) => ex.exerciseId === newExerciseId)) return;
        const newDef = get().getEffectiveLibrary()[newExerciseId];
        const updatedExercises = template.exercises.map((ex) => {
          if (ex.exerciseId !== oldExerciseId) return ex;
          const next = { ...ex, exerciseId: newExerciseId, progressionOverride: null };
          // Un agarre de jalón no tiene sentido en un press (P09-exercise-variants.md §4.5).
          const variant = cleanVariant(ex.variant, newDef);
          if (variant) next.variant = variant; else delete next.variant;
          return next;
        });
        set((s) => ({
          sessionTemplates: {
            ...s.sessionTemplates,
            [templateId]: { ...template, exercises: updatedExercises },
          },
        }));
      },

      removeExercise: (templateId, exerciseId) => {
        const template = get().getEffectiveTemplate(templateId);
        if (!template) return;
        const updatedExercises = template.exercises
          .filter((ex) => ex.exerciseId !== exerciseId)
          .map((ex, idx) => ({ ...ex, order: idx + 1 }));
        set((s) => ({
          sessionTemplates: {
            ...s.sessionTemplates,
            [templateId]: { ...template, exercises: updatedExercises },
          },
        }));
      },

      reorderExercise: (templateId, _exerciseId, _direction, reorderedExercises) => {
        const template = get().getEffectiveTemplate(templateId);
        if (!template || !reorderedExercises) return;
        set((s) => ({
          sessionTemplates: {
            ...s.sessionTemplates,
            [templateId]: { ...template, exercises: reorderedExercises },
          },
        }));
      },

      // ── Conditioning blocks (AMRAP/EMOM/for time) — editor actions ──────────
      // Same immutable pattern as updateExerciseParams/reorderExercise: read
      // the effective template, write it back.
      //
      // `templateId === '__free__'` no es una plantilla: es la sesión libre en
      // curso, que se edita durante el propio entreno. Las 3 acciones aceptan ese
      // id y escriben en `activeSession.freeBlocks`, así BlockEditorInline vale
      // igual en el editor de sesión que en WorkoutScreen.

      editFreeBlocks: (fn) => {
        set((s) => ({
          activeSession: { ...s.activeSession, freeBlocks: fn(s.activeSession.freeBlocks ?? []) },
        }));
      },

      addBlockToSession: (templateId, block) => {
        if (templateId === '__free__') { get().editFreeBlocks((bs) => [...bs, block]); return; }
        const template = get().getEffectiveTemplate(templateId);
        if (!template) return;
        const blocks = [...(template.blocks ?? []), block];
        set((s) => ({
          sessionTemplates: { ...s.sessionTemplates, [templateId]: { ...template, blocks } },
        }));
      },

      updateBlock: (templateId, blockId, updates) => {
        if (templateId === '__free__') {
          get().editFreeBlocks((bs) => bs.map((b) => b.id === blockId ? { ...b, ...updates } : b));
          return;
        }
        const template = get().getEffectiveTemplate(templateId);
        if (!template) return;
        const blocks = (template.blocks ?? []).map((b) => b.id === blockId ? { ...b, ...updates } : b);
        set((s) => ({
          sessionTemplates: { ...s.sessionTemplates, [templateId]: { ...template, blocks } },
        }));
      },

      // Reordena los bloques de una sesión. Los bloques no llevan campo `order`:
      // el orden ES el del array (spec de acondicionamiento), así que basta con
      // sustituirlo por el nuevo.
      reorderBlocks: (templateId, blocks) => {
        const template = get().getEffectiveTemplate(templateId);
        if (!template || blocks.length !== (template.blocks ?? []).length) return;
        set((s) => ({
          sessionTemplates: { ...s.sessionTemplates, [templateId]: { ...template, blocks } },
        }));
      },

      removeBlockFromSession: (templateId, blockId) => {
        if (templateId === '__free__') {
          get().editFreeBlocks((bs) => bs.filter((b) => b.id !== blockId));
          return;
        }
        const template = get().getEffectiveTemplate(templateId);
        if (!template) return;
        const blocks = (template.blocks ?? []).filter((b) => b.id !== blockId);
        set((s) => ({
          sessionTemplates: { ...s.sessionTemplates, [templateId]: { ...template, blocks } },
        }));
      },

      // Presets — frozen copies (device-global, not synced): inserting one
      // into a session just copies its fields with a fresh block id.
      saveBlockPreset: (block) => {
        const { id: _id, ...rest } = block;
        const preset = { presetId: generateId('bpre'), ...rest };
        set((s) => ({ blockPresets: [...(s.blockPresets ?? []), preset] }));
      },

      deleteBlockPreset: (presetId) => {
        set((s) => ({ blockPresets: (s.blockPresets ?? []).filter((p) => p.presetId !== presetId) }));
      },

      // Plantillas de sesión libre — se congelan desde una entrada YA guardada
      // del historial (el recap es quien las ofrece), no desde la sesión en
      // curso: al empezar no sabes si merece guardarse, al acabarla sí.
      // ── Sesiones libres (docs/specs/T06-free-sessions.md §4.3) ────────────────
      // Una sesión libre es un `sessionTemplate` con `programId: null`: todo lo
      // que edita plantillas (ejercicios, bloques, nombre) le vale tal cual.

      /**
       * Crea una sesión libre, vacía o desde un plan (`presetFromEntry`).
       * `asTemplate`: es una plantilla de sesión de la pestaña Plantillas
       * (`kind: 'template'`, como las de programa), no una sesión mía: no sale
       * en Inicio ni se entrena, solo se asigna (C06-group-classes.md §4.6).
       */
      createFreeTemplate: (plan = null, owner = 'me', { asTemplate = false } = {}) => {
        if (asTemplate && get()._templateLimitReached('sessionTemplates')) return get()._paywall('sessionTemplates');
        if (owner !== 'me' && get().isClientFrozen(owner)) return get()._paywall('frozen', owner);
        const id = generateId('tpl');
        const base = freeTemplateFromPreset(plan, {
          id, owner, newBlockId: () => generateId('blk'), lib: get().getEffectiveLibrary(),
        });
        const tpl = asTemplate ? { ...base, kind: 'template', onHome: false } : base;
        set((s) => ({ sessionTemplates: { ...s.sessionTemplates, [id]: tpl } }));
        if (owner !== 'me') get().markClientDirty(owner);
        return id;
      },

      /**
       * Guarda una sesión hecha sobre la marcha como sesión libre y le
       * REAPUNTA la entrada: esa primera vez pasa a ser su historial, así que la
       * próxima sale con los pesos puestos y el recap tiene con qué comparar.
       */
      saveEntryAsFreeTemplate: (entryId) => {
        const entry = get().workoutLog.find((e) => e.id === entryId);
        if (!entry) return null;
        const id = get().createFreeTemplate(presetFromEntry(entry));
        set((s) => ({
          workoutLog: s.workoutLog.map((e) => (
            e.id === entryId ? { ...e, sessionTemplateId: id, free: true, updatedAt: Date.now() } : e
          )),
        }));
        return id;
      },

      /**
       * Los ejercicios añadidos durante el entreno de una sesión libre pasan a
       * la sesión (§7.2), con las series que se hicieron y el objetivo que se
       * les puso. SOLO se añaden: reescribir la sesión con lo hecho borraría su
       * configuración (progresión, calentamiento…), que la entrada no lleva.
       */
      addEntryExercisesToTemplate: (entryId) => {
        const entry = get().workoutLog.find((e) => e.id === entryId);
        const tplId = entry?.sessionTemplateId;
        const tpl   = get().sessionTemplates[tplId];
        if (!tpl || tpl.programId) return 0;
        const have  = new Set(tpl.exercises.map((ex) => ex.exerciseId));
        const added = (entry.exercises ?? []).filter((ex) => ex.isAdHoc && !have.has(ex.exerciseId));
        added.forEach((ex) => {
          get().addExercise(tplId, ex.exerciseId);
          const lrx = logExRx(ex);
          const target = lrx.rows[0]?.target;
          const [lo, hi] = Array.isArray(target) ? target : [target, target];
          const cur = get().sessionTemplates[tplId]?.exercises?.find((e) => e.exerciseId === ex.exerciseId);
          get().updateExerciseParams(tplId, ex.exerciseId, {
            ...(ex.restSec != null ? { restSec: ex.restSec } : {}),
            ...rowsWith(cur, get().getEffectiveLibrary()[ex.exerciseId], {
              sets: Math.max(1, ex.sets?.length ?? 1),
              lo: lo ?? undefined,
              hi: hi ?? undefined,
            }),
          });
        });
        return added.length;
      },

      /**
       * «Cuenta como Sesión X» (§7.3): una sesión libre sustituye a una sesión de
       * la etapa en curso del programa activo, o deja de hacerlo (`null`). El
       * contador lo mueve `substitutionPatch`; el resto de la app lo lee de
       * `entry.countsAs`.
       */
      setEntryCountsAs: (entryId, templateId) => {
        const s     = get();
        const entry = s.workoutLog.find((e) => e.id === entryId);
        if (!entry || !isFreeEntry(entry)) return;
        const program = s.programs[s.profile.activeProgramId];
        let programs  = s.programs;
        if (program?.stages?.length) {
          const progress = athleteProgress(program);
          const days = new Set((program.stages[progress.currentStageIndex]?.days ?? [])
            .map((d) => d.sessionTemplateId));
          const patch = substitutionPatch(progress, {
            wasCounted: days.has(entry.countsAs),
            countsNow:  days.has(templateId),
            today:      localDay(entry.timestamp),
          });
          if (Object.keys(patch).length) programs = { ...programs, [program.id]: applyProgress(program, patch) };
        }
        set({
          programs,
          workoutLog: s.workoutLog.map((e) => {
            if (e.id !== entryId) return e;
            const next = { ...e, updatedAt: Date.now() };
            if (templateId) next.countsAs = templateId; else delete next.countsAs;
            return next;
          }),
        });
      },

      /**
       * Copia una sesión libre (C06-group-classes.md §4.6): asignar una plantilla a
       * un cliente o a mí, o duplicarla dentro de Plantillas (`asTemplate`).
       * Copia y no referencia, como los programas: adaptar la tuya o la del
       * cliente no toca la plantilla. Los bloques estrenan id para que sus
       * resultados no se comparen con los de la otra.
       */
      copyFreeTemplate: (templateId, { owner = 'me', name, asTemplate = false } = {}) => {
        const src = get().sessionTemplates[templateId];
        if (!src || src.programId) return null;
        if (asTemplate && get()._templateLimitReached('sessionTemplates')) return get()._paywall('sessionTemplates');
        if (owner !== 'me' && get().isClientFrozen(owner)) return get()._paywall('frozen', owner);
        const id   = generateId('tpl');
        const copy = JSON.parse(JSON.stringify(src));
        delete copy.fromTrainer;
        delete copy.trainerName;
        delete copy.kind;
        const tpl = {
          ...copy, id, owner,
          ...(name != null ? { name } : {}),
          blocks: (copy.blocks ?? []).map((b) => ({ ...b, id: generateId('blk') })),
          // Asignada a mí, a Inicio; una plantilla o la de un cliente, no.
          ...(asTemplate ? { kind: 'template', onHome: false } : { onHome: owner === 'me' }),
        };
        set((s) => ({ sessionTemplates: { ...s.sessionTemplates, [id]: tpl } }));
        if (owner !== 'me') get().markClientDirty(owner);
        return id;
      },

      /**
       * Lo que viaja a un cliente es su programa activo con sus sesiones
       * libres dentro (`_buildProgramJson`): tocar una de ellas es tocar lo
       * enviado. Sin programa no hay nada que enviar todavía.
       */
      /** Guarda cómo llama el entrenador a un ejercicio (§6.3). */
      setExerciseAlias: (name, exerciseId) => {
        const key = normName(name);
        if (!key || !exerciseId) return;
        set((s) => ({ exerciseAliases: { ...(s.exerciseAliases ?? {}), [key]: exerciseId } }));
      },

      markClientDirty: (clientId) => {
        const programId = get().clients[clientId]?.activeProgramId;
        if (programId) get().markProgramDirtyForClients(programId);
      },

      /**
       * Borra una sesión libre. Nunca la que está en curso. El historial no se
       * toca: sus entradas llevan `sessionName` y `free`, que es todo lo que
       * necesitan para pintarse sin la plantilla.
       */
      deleteFreeTemplate: (templateId) => {
        const tpl = get().sessionTemplates[templateId];
        if (!tpl || tpl.programId) return false;
        if (get().activeSession.templateId === templateId) return false;
        set((s) => {
          const sessionTemplates = { ...s.sessionTemplates };
          delete sessionTemplates[templateId];
          return { sessionTemplates };
        });
        if ((tpl.owner ?? 'me') !== 'me') get().markClientDirty(tpl.owner);
        return true;
      },

      // Transient handoff for the block movement picker: ExerciseSelectorScreen
      // writes the pick here instead of calling addExercise when navigated with
      // `blockPicker: true`; BlockEditorInline consumes it in a useEffect and clears it.
      setBlockPickerResult: (exerciseId) => {
        set((s) => ({ ui: { ...s.ui, _blockPickerResult: exerciseId } }));
      },

      addExercise: (templateId, exerciseId) => {
        if (get()._isFrozenOwned(templateId)) return get()._paywall('frozen');
        const template = get().getEffectiveTemplate(templateId);
        const { exerciseLibrary, customExercises } = get();
        const exDef = exerciseLibrary[exerciseId] ?? customExercises[exerciseId];
        if (!template || !exDef) return;
        // ponytail: se rechaza en vez de soportarse, como `addAdHocExercise`.
        // `setsState` va indexado por exerciseId: dos instancias comparten
        // series, "hecho", notas y borrado (fallo 15). El selector ya no las
        // ofrece; esto es la invariante donde se escribe. Si algún día hacen
        // falta (circuitos), la salida es `instanceId`, no relajar esto.
        if (template.exercises.some((ex) => ex.exerciseId === exerciseId)) return;
        const newExConfig = migrateExConfig({
          exerciseId, isKey: false, sets: exDef.sets ?? 3,
          restSec: exDef.restSec ?? 90,
          progressionOverride: null, limitationNote: null,
          order: template.exercises.length + 1,
        }, exDef);
        set((s) => ({
          sessionTemplates: {
            ...s.sessionTemplates,
            [templateId]: { ...template, exercises: [...template.exercises, newExConfig] },
          },
        }));
      },

      renameProgram: (programId, newName) => {
        if (get()._isFrozenOwned(programId)) return get()._paywall('frozen');
        set((s) => ({
          programs: {
            ...s.programs,
            [programId]: { ...s.programs[programId], name: newName },
          },
        }));
      },

      // Qué sesión toca: 'rotation' (la que más tiempo llevas sin hacer, por
      // defecto), 'weekly' (cada lunes vuelve a la A) o 'free' (ninguna). Es del
      // programa: le llega al cliente con él, y su entrenador ve la misma (U13 §8-9).
      setProgramSessionOrder: (programId, order) => {
        set((s) => ({
          programs: {
            ...s.programs,
            [programId]: { ...s.programs[programId], sessionOrder: order },
          },
        }));
      },

      renameSession: (templateId, newName) => {
        if (get()._isFrozenOwned(templateId)) return get()._paywall('frozen');
        const template = get().getEffectiveTemplate(templateId);
        if (!template) return;
        set((s) => ({
          sessionTemplates: {
            ...s.sessionTemplates,
            [templateId]: { ...template, name: newName },
          },
        }));
      },

      createEmptyProgram: (numSessions, programName = 'Mi programa', kind = 'program', durationWeeks = null) => {
        if (kind === 'template' && get()._templateLimitReached('programTemplates')) return get()._paywall('programTemplates');
        const programId = generateId('prog');
        const labels = DAY_LABELS;
        const colors = DAY_COLORS;
        const newTemplates = {};
        const programDays = [];
        for (let i = 0; i < numSessions; i++) {
          const templateId = generateId('tpl');
          const label = labels[i] ?? String(i + 1);
          newTemplates[templateId] = {
            id: templateId, programId,
            label, name: `Sesión ${label}`,
            emphasis: '', color: colors[i % colors.length], exercises: [],
          };
          programDays.push({ sessionTemplateId: templateId, label });
        }
        const program = withStages(
          {
            id: programId, name: programName, owner: 'me', kind,
            type: 'primary', status: 'active',
            createdAt: new Date().toISOString().split('T')[0],
            currentWeek: 1, onboardingSnapshot: { mode: 'manual' },
          },
          [{ id: generateId('stage'), name: 'Etapa 1', durationWeeks, days: programDays }],
          0,
        );
        set((s) => ({
          programs: { ...s.programs, [programId]: program },
          sessionTemplates: { ...s.sessionTemplates, ...newTemplates },
          profile: kind === 'template'
            ? s.profile
            : { ...s.profile, activeProgramId: programId, onboardingCompleted: true },
        }));
        return programId;
      },

      addSessionToProgram: (programId, stageIndex = null) => {
        if (get()._isFrozenOwned(programId)) return get()._paywall('frozen');
        const { programs } = get();
        const program = ensureStages(programs[programId]);
        if (!program) return;
        const labels = DAY_LABELS;
        const dayColors = DAY_COLORS;
        const targetStageIdx = stageIndex !== null ? stageIndex : (program.currentStageIndex ?? 0);
        const targetDays = program.stages[targetStageIdx]?.days ?? [];
        const i = targetDays.length;
        const label = labels[i] ?? String(i + 1);
        const tplId = generateId('tpl');
        const newTemplate = {
          id: tplId, programId, label, name: `Sesión ${label}`,
          emphasis: '', color: dayColors[i % dayColors.length], exercises: [],
        };
        const newDays = [...targetDays, { sessionTemplateId: tplId, label }];
        const newStages = program.stages.map((st, idx) =>
          idx === targetStageIdx ? { ...st, days: newDays } : st
        );
        set((s) => ({
          sessionTemplates: { ...s.sessionTemplates, [tplId]: newTemplate },
          programs: { ...s.programs, [programId]: withStages(program, newStages) },
        }));
      },

      // Clones a session (edited version wins) into the same stage/program.
      // Returns the new template id so the caller can jump to the copy.
      duplicateSessionInProgram: (programId, templateId) => {
        const { programs, sessionTemplates } = get();
        const program = ensureStages(programs[programId]);
        if (!program) return null;
        const labels = DAY_LABELS;
        const dayColors = DAY_COLORS;

        const stageIdx = program.stages.findIndex((st) => st.days.some((d) => d.sessionTemplateId === templateId));
        if (stageIdx < 0) return null;
        const days = program.stages[stageIdx].days;

        const src = sessionTemplates[templateId];
        if (!src) return null;

        // La copia va justo detrás del original; la letra definitiva la pone
        // `reorderSessionsInStage` (reetiqueta la etapa por posición).
        const i = days.findIndex((d) => d.sessionTemplateId === templateId) + 1;
        const label = labels[i] ?? String(i + 1);
        const tplId = generateId('tpl');
        const newTemplate = {
          ...src,
          id: tplId,
          programId,
          label,
          name: copyName(src.name ?? 'Sesión'),
          color: dayColors[i % dayColors.length],
          // The copy starts unlinked — otherwise edits to it would propagate
          // back to the original through the link group.
          exercises: (src.exercises ?? []).map((ex) => ({ ...ex, linkGroup: null })),
          blocks: (src.blocks ?? []).map((b) => ({ ...b, id: generateId('blk') })),
        };
        const newDays = [...days.slice(0, i), { sessionTemplateId: tplId, label }, ...days.slice(i)];

        const newStages = program.stages.map((st, idx) =>
          idx === stageIdx ? { ...st, days: newDays } : st
        );
        set((s) => ({
          sessionTemplates: { ...s.sessionTemplates, [tplId]: newTemplate },
          programs: { ...s.programs, [programId]: withStages(program, newStages) },
        }));
        get().reorderSessionsInStage(programId, stageIdx, newDays.map((d) => d.sessionTemplateId));
        return tplId;
      },

      removeSessionFromProgram: (programId, templateId) => {
        const { programs } = get();
        const program = ensureStages(programs[programId]);
        if (!program) return;

        const stageIdx = program.stages.findIndex((st) => st.days.some((d) => d.sessionTemplateId === templateId));
        const newStages = program.stages.map((st) => ({
          ...st,
          days: st.days.filter((d) => d.sessionTemplateId !== templateId),
        }));
        set((s) => {
          const nextSessionTemplates = { ...s.sessionTemplates };
          delete nextSessionTemplates[templateId];
          return {
            programs: { ...s.programs, [programId]: withStages(program, newStages) },
            sessionTemplates: nextSessionTemplates,
          };
        });
        // Las letras son la posición en la etapa: la que pierde una sesión se reetiqueta.
        if (stageIdx >= 0) {
          get().reorderSessionsInStage(programId, stageIdx, newStages[stageIdx].days.map((d) => d.sessionTemplateId));
        }
      },

      // Reorders the sessions of a stage to match `orderedTemplateIds`. The
      // A/B/C… label means "position in the stage", not an identity — same
      // convention as addSessionToProgram — so labels are reassigned by
      // position. The session NAME is left alone: a session called "Sesión A"
      // that moves to slot B keeps its name until the user renames it.
      // `stageIndex` null means "the active stage" (callers that predate the
      // unified model still pass null for what used to be a stage-less program).
      reorderSessionsInStage: (programId, stageIndex, orderedTemplateIds) => {
        const { programs } = get();
        const program = ensureStages(programs[programId]);
        if (!program) return;
        const idx  = stageIndex ?? program.currentStageIndex ?? 0;
        const days = program.stages[idx]?.days ?? [];
        if (orderedTemplateIds.length !== days.length) return;

        const labels  = DAY_LABELS;
        const newDays = orderedTemplateIds.map((id, i) => ({
          ...days.find((d) => d.sessionTemplateId === id),
          sessionTemplateId: id,
          label: labels[i] ?? String(i + 1),
        }));

        set((s) => {
          const relabel = (bag) => {
            const next = { ...bag };
            newDays.forEach(({ sessionTemplateId, label }) => {
              if (next[sessionTemplateId]) next[sessionTemplateId] = { ...next[sessionTemplateId], label };
            });
            return next;
          };
          const nextProgram = withStages(
            program,
            program.stages.map((st, i) => (i === idx ? { ...st, days: newDays } : st)),
          );
          return {
            programs:         { ...s.programs, [programId]: nextProgram },
            sessionTemplates: relabel(s.sessionTemplates),
          };
        });
      },

      // Añade una etapa al final, derivada de otra.
      //
      // `rx` es la REGLA de etapa (`stageRx.js`): la transformación que
      // convierte los ejercicios de la etapa de origen en los de la nueva
      // (+1 serie, rango más corto, descarga…). Sin `rx` la etapa es una copia
      // literal, que es el comportamiento de siempre.
      //
      // `sourceStageIdx` por defecto es la última etapa. Al montar una escalera
      // hay que pasar SIEMPRE el índice de la etapa base: los peldaños derivan
      // de la base, no del anterior (spec §2.4).
      addStageToProgram: (programId, { rx = null, sourceStageIdx = null, name = null, durationWeeks = 4 } = {}) => {
        if (get()._isFrozenOwned(programId)) return get()._paywall('frozen');
        const { programs, sessionTemplates, clients, exerciseLibrary, customExercises } = get();
        const program = ensureStages(programs[programId]);
        if (!program) return;
        const existingStages = program.stages;
        const updatedSessionTemplates = { ...sessionTemplates };
        const allExercises = { ...exerciseLibrary, ...customExercises };

        // Ids de grupo frescos: las
        // copias siguen vinculadas entre sí dentro de la etapa nueva, pero nunca
        // a la de origen. Sin esto, editar un ejercicio de la fase 2 editaría el
        // de la fase 1 — que es justo lo que las fases existen para separar.
        const groupMap = {};
        const remapGroup = (g) => {
          if (!g) return null;
          if (!groupMap[g]) groupMap[g] = generateId('lnk');
          return groupMap[g];
        };

        function cloneDays(sourceDays) {
          return sourceDays.map(({ sessionTemplateId, label }) => {
            const src = sessionTemplates[sessionTemplateId];
            const newTplId = generateId('tpl');
            updatedSessionTemplates[newTplId] = {
              ...(src ?? { exercises: [], emphasis: '', color: 'var(--accent)' }),
              id: newTplId, programId,
              // La copia es la evolución de la de origen: sin esta cadena, la
              // primera sesión de cada etapa nueva deja al cliente sin chip de
              // progresión y sin pesos de referencia (spec §4.1).
              derivedFrom: sessionTemplateId,
              exercises: applyRx(src?.exercises ?? [], rx, allExercises)
                .map((ex) => (ex.linkGroup ? { ...ex, linkGroup: remapGroup(ex.linkGroup) } : ex)),
            };
            return { sessionTemplateId: newTplId, label };
          });
        }

        const srcIdx = sourceStageIdx ?? existingStages.length - 1;
        const source = existingStages[srcIdx] ?? existingStages[existingStages.length - 1];
        const newStage = {
          id: generateId('stage'),
          name: name ?? `Etapa ${existingStages.length + 1}`,
          durationWeeks,
          days: cloneDays(source.days ?? []),
          // Procedencia, para que la hoja de etapa pueda decir "derivada de
          // Acumulación · +1 serie". NADA en runtime la lee.
          ...(rx ? { rx, derivedFromStageId: source.id ?? null } : {}),
        };

        // Al añadir una etapa detrás, la que está en curso se cierra por donde
        // de hecho va el ATLETA — ver `closeOpenStage`, que explica por qué no
        // es opcional.
        //
        // El progreso hay que leerlo de quien lo tiene: en el móvil del
        // entrenador, los campos del programa son de SU copia y no se mueven
        // nunca (él no entrena el programa del cliente), así que cerraría la
        // etapa en 1 semana por muchas que lleve el cliente. `athleteProgress`
        // lee el blob del cliente (C03-stage-locks.md §9, P08-weeks-model.md §3.7).
        const progress = athleteProgress(program, ownerClient(clients, program));
        const updatedStages = [...closeOpenStage(existingStages, progress.currentStageIndex, progress), newStage];

        set((s) => ({
          sessionTemplates: updatedSessionTemplates,
          programs: { ...s.programs, [programId]: withStages(program, updatedStages) },
        }));
      },

      // Añade VARIOS peldaños de golpe detrás de una etapa base, en una sola
      // escritura. Todos derivan de la base (no en cadena), así que los deltas
      // son absolutos y editar un peldaño no descoloca los siguientes.
      //
      // `rungs`: [{ name, durationWeeks, rx }]. Devuelve el índice del primer
      // peldaño creado para que la pantalla pueda saltar ahí.
      addStageLadder: (programId, { sourceStageIdx, rungs }) => {
        const { programs, sessionTemplates, clients, exerciseLibrary, customExercises } = get();
        const program = ensureStages(programs[programId]);
        if (!program || !rungs?.length) return null;
        const existingStages = program.stages;
        const source = existingStages[sourceStageIdx] ?? existingStages[existingStages.length - 1];
        if (!source) return null;

        const updatedSessionTemplates = { ...sessionTemplates };
        const allExercises = { ...exerciseLibrary, ...customExercises };

        const newStages = rungs.map(({ name, durationWeeks, rx }) => {
          // Un mapa de grupos por peldaño: cada etapa queda vinculada consigo
          // misma y con ninguna otra.
          const groupMap = {};
          const remapGroup = (g) => {
            if (!g) return null;
            if (!groupMap[g]) groupMap[g] = generateId('lnk');
            return groupMap[g];
          };
          return {
          id: generateId('stage'),
          name,
          durationWeeks: durationWeeks ?? 4,
          days: (source.days ?? []).map(({ sessionTemplateId, label }) => {
            const src = sessionTemplates[sessionTemplateId];
            const newTplId = generateId('tpl');
            updatedSessionTemplates[newTplId] = {
              ...(src ?? { exercises: [], emphasis: '', color: 'var(--accent)' }),
              id: newTplId, programId,
              derivedFrom: sessionTemplateId,
              exercises: applyRx(src?.exercises ?? [], rx, allExercises)
                .map((ex) => (ex.linkGroup ? { ...ex, linkGroup: remapGroup(ex.linkGroup) } : ex)),
            };
            return { sessionTemplateId: newTplId, label };
          }),
          ...(rx ? { rx, derivedFromStageId: source.id ?? null } : {}),
          };
        });

        // Misma razón que en `addStageToProgram`: con una etapa abierta delante
        // el cliente no puede salir de ella nunca.
        const progress = athleteProgress(program, ownerClient(clients, program));
        const closed   = closeOpenStage(existingStages, progress.currentStageIndex, progress);

        set((s) => ({
          sessionTemplates: updatedSessionTemplates,
          programs: { ...s.programs, [programId]: withStages(program, [...closed, ...newStages]) },
        }));
        return existingStages.length;
      },

      updateStage: (programId, stageIndex, updates) => {
        if (get()._isFrozenOwned(programId)) return get()._paywall('frozen');
        const { programs } = get();
        const program = ensureStages(programs[programId]);
        if (!program) return;
        // `updates` es un patch arbitrario y es la única vía por la que una etapa
        // puede quedarse sin `days` después de pasar por `ensureStages`.
        const newStages = program.stages.map((st, i) =>
          i === stageIndex ? { ...st, ...updates, days: updates.days ?? st.days ?? [] } : st);
        set((s) => ({ programs: { ...s.programs, [programId]: withStages(program, newStages) } }));
      },

      // Every program keeps at least one stage (`docs/specs/P06-stage-planner.md`
      // §3): removing the last one is a no-op, and there is no longer a
      // "collapse back to a stage-less program" branch.
      removeStageFromProgram: (programId, stageIndex) => {
        const { programs } = get();
        const program = ensureStages(programs[programId]);
        if (!program || program.stages.length <= 1) return;
        const newStages = program.stages.filter((_, i) => i !== stageIndex);
        const currentIdx = program.currentStageIndex ?? 0;
        const newCurrentIdx = stageIndex <= currentIdx ? Math.max(0, currentIdx - 1) : currentIdx;
        set((s) => ({
          programs: { ...s.programs, [programId]: withStages(program, newStages, newCurrentIdx) },
        }));
      },

      setCurrentStage: (programId, stageIndex) => {
        const { programs, clientSync } = get();
        const program = programs[programId];
        if (!program?.stages?.length) return;
        const targetStage = program.stages[stageIndex];
        if (!targetStage) return;
        // The guard lives here, not in the screens: Home's picker, the program
        // editor and the end-of-stage banner all route through this action.
        if (isStageLocked(program, stageIndex, clientSync)) return;
        // Activar implica desbloquear: si el entrenador te trae aquí, la etapa
        // queda abierta — un candado sobre la etapa en la que YA estás solo
        // puede confundir. En el móvil del cliente es un no-op (no puede llegar
        // a una etapa bloqueada, el guard de arriba lo corta).
        const newStages = program.stages.map((st, i) => (i === stageIndex ? { ...st, locked: false } : st));
        // El sello significa "el AUTOR del programa movió la etapa a propósito"
        // y dispara el salto en el cliente al importar. Deducirlo comparando
        // índices no valía (la copia del entrenador se queda atrás en cuanto el
        // cliente avanza solo — ver spec §9.1). Solo sella el autor: en el móvil
        // del cliente, para un programa del entrenador, quien mueve no es el
        // autor, y sellar ahí le daría al campo dos significados por dispositivo.
        const isAuthor = !(clientSync?.slotId && clientSync.trainerProgramIds?.includes(programId));
        set((s) => ({
          programs: {
            ...s.programs,
            [programId]: applyProgress(withStages(program, newStages, stageIndex), {
              ...(isAuthor ? { stageActivatedAt: new Date().toISOString() } : {}),
              ...stageReset(stageIndex),
            }),
          },
          stageBannerSnooze: withoutKey(s.stageBannerSnooze, programId),
        }));
      },

      advanceStage: (programId) => {
        const { programs, clientSync } = get();
        const program = programs[programId];
        if (!program?.stages?.length) return;
        const currentIdx = program.currentStageIndex ?? 0;
        const nextIdx = currentIdx + 1;
        if (nextIdx >= program.stages.length) return;
        if (isStageLocked(program, nextIdx, clientSync)) return;
        set((s) => ({
          programs: {
            ...s.programs,
            [programId]: applyProgress(withStages(program, program.stages, nextIdx), stageReset(nextIdx)),
          },
          stageBannerSnooze: withoutKey(s.stageBannerSnooze, programId),
        }));
      },

      // Semanas que el ATLETA añade a su etapa desde el aviso de fin
      // (P08-weeks-model.md §6.1). Es progreso, no definición: `durationWeeks` es
      // del autor y la duración real es la suma. En el móvil del entrenador,
      // para el programa de un cliente, no hace nada — él cambia la duración
      // en el editor.
      extendStage: (programId, weeks = 1) => {
        const program = get().programs[programId];
        // `owner` y no `ownerClient`: este devuelve null si el cliente ya no está
        // en la lista, y dejaría pasar su programa.
        if (!program || (program.owner && program.owner !== 'me')) return;
        const extra = athleteProgress(program).stageExtraWeeks + weeks;
        set((s) => ({
          programs: { ...s.programs, [programId]: applyProgress(program, { stageExtraWeeks: extra }) },
        }));
      },

      // Oculta el aviso de fin de etapa hasta `until` ('YYYY-MM-DD'). Local.
      snoozeStageBanner: (programId, until) => {
        set((s) => ({ stageBannerSnooze: { ...s.stageBannerSnooze, [programId]: until } }));
      },

      setEditingProgram: (programId) => {
        // El programa de un cliente congelado se ve, no se edita (M01 §4.5).
        const owner = get().programs[programId]?.owner;
        if (owner && owner !== 'me' && get().isClientFrozen(owner)) return get()._paywall('frozen', owner);
        set((s) => ({ ui: { ...s.ui, _editingProgramId: programId } }));
        get().navigate('programEditor');
      },

      setPrintingProgram: (programId) => {
        set((s) => ({ ui: { ...s.ui, _viewingProgramId: programId } }));
        get().navigate('programPrint');
      },

      cloneProgramFromTemplate: (sourceProgramId, { owner = 'me', kind = 'program', name = null } = {}) => {
        const { programs, sessionTemplates } = get();
        const srcProgram = programs[sourceProgramId];
        if (!srcProgram) return null;
        if (kind === 'template' && get()._templateLimitReached('programTemplates')) return get()._paywall('programTemplates');
        if (owner !== 'me' && get().isClientFrozen(owner)) return get()._paywall('frozen', owner);

        const newProgramId = generateId('prog');
        const newTemplates = {};
        const idMap = {};   // id de sesión del origen → id de su copia

        function cloneDays(days) {
          return (days ?? []).map(({ sessionTemplateId, label }) => {
            const srcTemplate = sessionTemplates[sessionTemplateId];
            const newTemplateId = generateId('tpl');
            idMap[sessionTemplateId] = newTemplateId;
            newTemplates[newTemplateId] = {
              ...(srcTemplate ?? { exercises: [], emphasis: '', color: 'var(--accent)' }),
              id: newTemplateId, programId: newProgramId,
            };
            return { sessionTemplateId: newTemplateId, label };
          });
        }

        // `ensureStages` cubre las copias de programas guardados antes de
        // unificar el modelo; a partir de ahí siempre hay al menos una etapa.
        const stagedSrc = ensureStages(srcProgram);
        const newStages = stagedSrc.stages.map((stage) => ({
          ...stage,
          days: cloneDays(stage.days ?? []),
        }));

        // `derivedFrom` copiado apunta a las sesiones del original: sin
        // remapearlo, la etapa 2 de la copia no encadena con su etapa 1 y el
        // cliente no ve pesos de referencia. Lo que queda fuera del programa, a null.
        Object.values(newTemplates).forEach((tpl) => {
          tpl.derivedFrom = idMap[tpl.derivedFrom] ?? null;
        });

        const newIdx = stagedSrc.currentStageIndex ?? 0;
        // Programa nuevo, progreso nuevo: el del origen (lo que se entrenó con
        // él, si alguien lo hizo) no es de quien recibe la copia.
        const newProgram = applyProgress(withStages(
          {
            ...stagedSrc, id: newProgramId, name: name ?? stagedSrc.name,
            owner, kind, status: 'active', archivedAt: null,
            createdAt: new Date().toISOString().split('T')[0],
          },
          newStages,
          newIdx,
        ), { ...stageReset(Math.min(newIdx, newStages.length - 1)), programStartedOn: null });
        const forClient = owner !== 'me';

        set((s) => {
          const update = {
            programs: { ...s.programs, [newProgramId]: newProgram },
            sessionTemplates: { ...s.sessionTemplates, ...newTemplates },
          };
          if (forClient) {
            const existingClient = s.clients[owner] ?? {};
            const hasActiveProgram = !!(existingClient.activeProgramId && s.programs[existingClient.activeProgramId]);
            // Sin lista que mantener: sólo el activo, y sólo si no tenía.
            if (!hasActiveProgram) {
              update.clients = { ...s.clients, [owner]: { ...existingClient, activeProgramId: newProgramId } };
            }
            // El editor no se abre aquí: quien quiera abrirlo llama a
            // `setEditingProgram`. Dejar `_editingProgramId` puesto sin abrirlo
            // hacía que el «Editar» de mi Programa abriera el del cliente.
          } else if (kind !== 'template') {
            update.profile = { ...s.profile, activeProgramId: newProgramId, onboardingCompleted: true };
          }
          return update;
        });

        return newProgramId;
      },

      // ══════════════════════════════════════════════════════════════════════
      // ACTIVE SESSION
      // ══════════════════════════════════════════════════════════════════════

      /**
       * `forClient`: el entreno es de un cliente sin app y se guarda en su
       * historial. `loggedAt` + `logOnly`: «Apuntar sesión pasada», sin reloj ni
       * descansos (C05-trainer-logging.md §3.3-3.4).
       */
      /**
       * `prefill` (un texto pegado, C05-trainer-logging.md §6.4): `{ setsState, adHoc }`
       * con las series ya leídas. Las de la sesión van a su sitio, recortadas o
       * completadas a sus series (el Workout no admite más); el resto entra como
       * ejercicios añadidos.
       */
      startSession: (templateId, { forClient = null, loggedAt = null, logOnly = false, prefill = null } = {}) => {
        if (forClient && get().isClientFrozen(forClient)) return get()._paywall('frozen', forClient);
        const template = get().getEffectiveTemplate(templateId);
        if (!template) return;
        const emptySet = () => ({ weight: '', reps: '', time: '', done: false });
        const setsState = {};
        const nSets = sessionSetCount(get(), templateId, forClient, loggedAt ?? Date.now());
        template.exercises.forEach((ex) => {
          const { exerciseId } = ex;
          const given = prefill?.setsState?.[exerciseId] ?? [];
          setsState[exerciseId] = Array.from({ length: nSets(ex) }, (_, i) => given[i] ?? emptySet());
        });
        const adHocExercises = (prefill?.adHoc ?? [])
          .filter((a) => !setsState[a.exerciseId])
          .map((a) => ({ exerciseId: a.exerciseId, setsState: a.setsState }));
        set({
          activeSession: {
            ...INITIAL_ACTIVE_SESSION, templateId, setsState, adHocExercises,
            variants: prefill?.variants ?? {},
            startedAt: Date.now(), forClient, loggedAt, logOnly,
          },
          ui: { ...get().ui, view: 'workout' },
        });
        get().navigate('workout');
      },

      // Sobre la marcha, siempre en blanco. Una sesión libre guardada se
      // empieza con `startSession`, como cualquier plantilla.
      startFreeSession: () => {
        set({
          activeSession: { ...INITIAL_ACTIVE_SESSION, templateId: '__free__', startedAt: Date.now() },
          ui: { ...get().ui, view: 'workout' },
        });
        get().navigate('workout');
      },

      updateFreeSessionName: (name) =>
        set((s) => ({ activeSession: { ...s.activeSession, freeSessionName: name } })),

      /** Sets the client's per-exercise feedback note for the active session. */
      // `undefined` borra la clave: vuelve a la del programa.
      setSessionVariant: (exerciseId, variant) =>
        set((s) => {
          const variants = { ...(s.activeSession.variants ?? {}) };
          if (variant === undefined) delete variants[exerciseId]; else variants[exerciseId] = variant;
          return { activeSession: { ...s.activeSession, variants } };
        }),

      setExerciseNote: (exerciseId, text) =>
        set((s) => ({
          activeSession: {
            ...s.activeSession,
            exerciseNotes: { ...(s.activeSession.exerciseNotes ?? {}), [exerciseId]: text },
          },
        })),

      // Reconciles activeSession.setsState with the current template.
      // Call this when entering WorkoutScreen after editing the program:
      // it adds missing exercises and adjusts set counts to match exConfig.sets.
      syncSessionSets: () => {
        const { activeSession, getEffectiveTemplate } = get();
        if (!activeSession.templateId) return;
        const template = getEffectiveTemplate(activeSession.templateId);
        if (!template) return;
        const setsState = { ...activeSession.setsState };
        let changed = false;
        const emptySet = () => ({ weight: '', reps: '', time: '', done: false });
        const nSets = sessionSetCount(get(), activeSession.templateId, activeSession.forClient, activeSession.loggedAt ?? Date.now());

        template.exercises.forEach((ex) => {
          const { exerciseId } = ex;
          const sets = nSets(ex);
          const existing = setsState[exerciseId] ?? [];
          if (existing.length !== sets) {
            changed = true;
            setsState[exerciseId] = existing.length < sets
              ? [...existing, ...Array.from({ length: sets - existing.length }, emptySet)]
              : existing.slice(0, sets);
          }
        });

        if (changed) {
          set((s) => ({ activeSession: { ...s.activeSession, setsState } }));
        }
      },

      toggleSetDone: (exerciseId, setIndex) => {
        const { activeSession, exerciseLibrary, customExercises } = get();
        const sets = activeSession.setsState[exerciseId] ?? [];
        const set_ = sets[setIndex];
        if (!set_) return { changed: false, done: false };
        const hasData = set_.weight !== '' || set_.reps !== '' || set_.time !== '';
        const nowDone = !set_.done;
        // Actualizar visualmente solo si tiene datos propios o ya estaba marcado (para desmarcar)
        const changed = hasData || set_.done;
        if (changed) {
          const updatedSets = sets.map((s, i) => i === setIndex ? { ...s, done: nowDone } : s);
          set((s) => ({
            activeSession: {
              ...s.activeSession,
              setsState: { ...s.activeSession.setsState, [exerciseId]: updatedSets },
            },
          }));
        }
        // Siempre triggear el timer al marcar (aunque no haya datos)
        if (nowDone) {
          const exDef = exerciseLibrary[exerciseId] ?? customExercises?.[exerciseId];
          const template = activeSession.templateId ? get().getEffectiveTemplate(activeSession.templateId) : null;
          const exIdx    = template?.exercises?.findIndex((e) => e.exerciseId === exerciseId) ?? -1;
          const exConfig = exIdx >= 0 ? template.exercises[exIdx] : null;

          // Superset: only the LAST member of the chain rests — a member
          // chained to the next (supersetWithNext) alternates with no rest.
          // Guarded by exIdx < length-1 so a stale flag on a now-last exercise
          // (its former chain partner was deleted) can't silently kill its timer.
          const hasNext = exIdx >= 0 && exIdx < template.exercises.length - 1;
          // Tipos de fila (P24-17): antes de una serie de drop set no se descansa; antes
          // de una de descanso-pausa, lo que diga su fila. Las filas del programa.
          const rows = exConfig?.rows;
          const next = rows && setIndex + 1 < sets.length ? rows[rowOfSet(rows, setIndex + 1)] : null;
          if (!(exConfig?.supersetWithNext && hasNext) && next?.type !== 'drop') {
            const restSec = next?.type === 'rp' ? next.rest ?? 15 : exConfig?.restSec ?? exDef?.restSec ?? 90;
            get().startRestTimer(restSec, exDef?.name ?? exerciseId);
          }
        }
        return { changed, done: nowDone };
      },

      updateSetField: (exerciseId, setIndex, field, value) => {
        const { activeSession } = get();
        const sets = activeSession.setsState[exerciseId] ?? [];
        const updatedSets = sets.map((s, i) => i === setIndex ? { ...s, [field]: value } : s);
        set((s) => ({
          activeSession: {
            ...s.activeSession,
            setsState: { ...s.activeSession.setsState, [exerciseId]: updatedSets },
          },
        }));
      },

      updateSessionNotes: (notes) => {
        set((s) => ({ activeSession: { ...s.activeSession, notes } }));
      },

      addAdHocExercise: (exerciseId) => {
        const allExercises = { ...get().exerciseLibrary, ...get().customExercises };
        const def = allExercises[exerciseId];
        const numSets = def?.sets ?? 3;
        const emptySet = () => ({ weight: '', reps: '', time: '', done: false });
        set((s) => {
          if ((s.activeSession.adHocExercises ?? []).some((e) => e.exerciseId === exerciseId)) return s;
          return {
            activeSession: {
              ...s.activeSession,
              adHocExercises: [
                ...(s.activeSession.adHocExercises ?? []),
                { exerciseId, setsState: Array.from({ length: numSets }, emptySet) },
              ],
            },
          };
        });
      },

      removeAdHocExercise: (exerciseId) => {
        set((s) => ({
          activeSession: {
            ...s.activeSession,
            adHocExercises: s.activeSession.adHocExercises.filter((e) => e.exerciseId !== exerciseId),
          },
        }));
      },

      updateAdHocSet: (exerciseId, setIdx, field, value) => {
        set((s) => ({
          activeSession: {
            ...s.activeSession,
            adHocExercises: s.activeSession.adHocExercises.map((ex) =>
              ex.exerciseId !== exerciseId ? ex : {
                ...ex,
                setsState: ex.setsState.map((st, i) => i === setIdx ? { ...st, [field]: value } : st),
              }
            ),
          },
        }));
      },

      toggleAdHocSetDone: (exerciseId, setIdx) => {
        const prevDone = get().activeSession.adHocExercises
          .find((ex) => ex.exerciseId === exerciseId)?.setsState[setIdx]?.done;
        set((s) => ({
          activeSession: {
            ...s.activeSession,
            adHocExercises: s.activeSession.adHocExercises.map((ex) =>
              ex.exerciseId !== exerciseId ? ex : {
                ...ex,
                setsState: ex.setsState.map((st, i) => i === setIdx ? { ...st, done: !st.done } : st),
              }
            ),
          },
        }));
        return { changed: true, done: !prevDone };
      },

      /**
       * Configuración de un ejercicio ad-hoc — reps/tiempo objetivo y descanso.
       *
       * Hasta aquí no había NINGUNA: `WorkoutScreen` se inventaba el `exConfig`
       * en cada render con los valores por defecto de la biblioteca, así que no
       * existía sitio donde escribir un cambio. Ahora la entrada lleva el suyo,
       * y lo que no se toca sigue saliendo del `def` (patch parcial, no una
       * copia entera de la configuración por defecto).
       *
       * `sets` NO vive aquí: es `setsState.length` y punto. Dos fuentes para el
       * mismo número se separan en cuanto alguien pulsa "añadir serie".
       */
      setAdHocConfig: (exerciseId, patch) => {
        set((s) => ({
          activeSession: {
            ...s.activeSession,
            adHocExercises: (s.activeSession.adHocExercises ?? []).map((ex) =>
              ex.exerciseId !== exerciseId ? ex : { ...ex, config: { ...(ex.config ?? {}), ...patch } }
            ),
          },
        }));
      },

      /**
       * Cambia CUÁNTAS series tiene un ejercicio ad-hoc. Nunca por debajo de las
       * que ya tienen algo registrado: bajar el contador es planificar, no
       * borrar lo hecho.
       */
      setAdHocSets: (exerciseId, n) => {
        const emptySet = () => ({ weight: '', reps: '', time: '', done: false });
        set((s) => ({
          activeSession: {
            ...s.activeSession,
            adHocExercises: (s.activeSession.adHocExercises ?? []).map((ex) => {
              if (ex.exerciseId !== exerciseId) return ex;
              const withData = ex.setsState.reduce(
                (last, set, i) => (set.weight !== '' || set.reps !== '' || set.time !== '' || set.done ? i + 1 : last),
                0,
              );
              const target = Math.max(1, withData, Math.min(20, n));
              if (target === ex.setsState.length) return ex;
              return {
                ...ex,
                setsState: target < ex.setsState.length
                  ? ex.setsState.slice(0, target)
                  : [...ex.setsState, ...Array.from({ length: target - ex.setsState.length }, emptySet)],
              };
            }),
          },
        }));
      },

      addAdHocSet: (exerciseId) => {
        set((s) => ({
          activeSession: {
            ...s.activeSession,
            adHocExercises: s.activeSession.adHocExercises.map((ex) =>
              ex.exerciseId !== exerciseId ? ex : {
                ...ex,
                setsState: [...ex.setsState, { weight: '', reps: '', time: '', done: false }],
              }
            ),
          },
        }));
      },

      addSetToSession: (exerciseId) => {
        set((s) => {
          const current = s.activeSession.setsState[exerciseId] ?? [];
          const lastSet = current[current.length - 1] ?? {};
          const newSet = { weight: lastSet.weight ?? '', reps: '', time: '', done: false };
          return {
            activeSession: {
              ...s.activeSession,
              setsState: { ...s.activeSession.setsState, [exerciseId]: [...current, newSet] },
            },
          };
        });
      },

      // Dropset — sub-series on the last work set, no rest timer, prefilled at
      // −20% of the previous weight (mother set or last drop), rounded to 2.5.
      addDropToLastSet: (exerciseId) => {
        set((s) => ({
          activeSession: {
            ...s.activeSession,
            setsState: updateLastSetDrops(s.activeSession.setsState, exerciseId, (drops, motherSet) => {
              const prevWeight = drops.length > 0
                ? parseFloat(drops[drops.length - 1].weight)
                : parseFloat(motherSet.weight);
              const nextWeight = !isNaN(prevWeight)
                ? String(Math.max(0, Math.round((prevWeight * 0.8) / 2.5) * 2.5))
                : '';
              return [...drops, { weight: nextWeight, reps: '', done: false }];
            }),
          },
        }));
      },

      updateDropField: (exerciseId, dropIndex, field, value) => {
        set((s) => ({
          activeSession: {
            ...s.activeSession,
            setsState: updateLastSetDrops(s.activeSession.setsState, exerciseId, (drops) =>
              drops.map((d, i) => i === dropIndex ? { ...d, [field]: value } : d)),
          },
        }));
      },

      toggleDropDone: (exerciseId, dropIndex) => {
        set((s) => ({
          activeSession: {
            ...s.activeSession,
            setsState: updateLastSetDrops(s.activeSession.setsState, exerciseId, (drops) =>
              drops.map((d, i) => i === dropIndex ? { ...d, done: !d.done } : d)),
          },
        }));
      },

      removeDropFromLastSet: (exerciseId, dropIndex) => {
        set((s) => ({
          activeSession: {
            ...s.activeSession,
            setsState: updateLastSetDrops(s.activeSession.setsState, exerciseId, (drops) =>
              drops.filter((_, i) => i !== dropIndex)),
          },
        }));
      },

      // ── Conditioning blocks — workout runtime ───────────────────────────────
      // Wall-clock only (spec §4): the source of truth is startedAt; the UI
      // derives everything else per render via src/utils/conditioningBlocks.

      startBlock: (blockId) => {
        const block = activeSessionBlocks(get()).find((b) => b.id === blockId);
        if (!block) return;

        const startedAt = Date.now();
        set((s) => ({
          activeSession: {
            ...s.activeSession,
            blockState: {
              ...(s.activeSession.blockState ?? {}),
              [blockId]: { startedAt, finishedAt: null, rounds: 0, extraReps: 0, failed: [], timeSec: null },
            },
          },
        }));

        // A block has its own clock — the rest timer (and its notification)
        // yields to it.
        get().stopRestTimer();

        // Native chronometer notification for formats with a known end
        // (amrap: cap; emom: interval×rounds). for_time has no known end.
        const endMs = block.format === 'amrap' && block.capSec ? block.capSec * 1000
          : block.format === 'emom' ? (block.intervalSec ?? 60) * (block.rounds ?? 1) * 1000
          : null;
        if (endMs) {
          const name = block.name || i18n.t(`blocks.formats.${block.format}`);
          showCountdownNotification(name, startedAt + endMs).catch(() => {});
        }
      },

      updateBlockState: (blockId, patch) => {
        set((s) => {
          const current = s.activeSession.blockState?.[blockId];
          if (!current) return s;
          return {
            activeSession: {
              ...s.activeSession,
              blockState: { ...s.activeSession.blockState, [blockId]: { ...current, ...patch } },
            },
          };
        });
      },

      finishBlock: (blockId) => {
        const { activeSession } = get();
        const st = activeSession.blockState?.[blockId];
        if (!st || st.finishedAt) return;
        const block = activeSessionBlocks(get()).find((b) => b.id === blockId);

        const patch = { finishedAt: Date.now() };
        // for_time: freeze the score at the moment of finishing (unless the
        // athlete's time was already set, e.g. reopened + refinished).
        if (block?.format === 'for_time' && st.timeSec == null) {
          patch.timeSec = forTimeElapsed(block, st.startedAt, Date.now()).elapsedSec;
        }
        get().updateBlockState(blockId, patch);

        // Drop the block's countdown notification — but never kill an active
        // rest timer's (they share the same native notification slot).
        if (!get().ui.restTimer.active) dismissCountdownNotification().catch(() => {});
      },

      resetBlock: (blockId) => {
        set((s) => {
          const next = { ...(s.activeSession.blockState ?? {}) };
          delete next[blockId];
          return { activeSession: { ...s.activeSession, blockState: next } };
        });
        if (!get().ui.restTimer.active) dismissCountdownNotification().catch(() => {});
      },

      saveSession: () => {
        const { activeSession, getEffectiveTemplate, programs, clients } = get();
        if (!activeSession.templateId) return { ok: false, error: 'No hay sesión activa' };
        // De quién es el entreno (C05-trainer-logging.md §3.3): se lee y se escribe
        // en su historial. Un cliente sin app no toca mi `workoutLog`.
        const forClient  = activeSession.forClient ?? null;
        const workoutLog = ownerLogOf(get(), forClient);
        const savedAt    = activeSession.loggedAt ?? Date.now();

        // Lo que toca después de guardar, en las dos ramas. El envío al
        // entrenador ya no va aquí: lo dispara el cambio de `workoutLog`
        // (suscriptor al final del fichero, C04-qa-sep-conexion.md §3.2 a).
        const finish = (entryId) => {
          get().stopRestTimer();
          // Per-session Drive backup (fire and forget, non-blocking)
          const driveState = get().driveBackup;
          if (driveState.enabled && driveState.frequency === 'session') {
            get().performDriveBackup().catch(() => {});
          }
          return { ok: true, entryId };
        };

        // Lo que se hizo de verdad: la variante de hoy si se cambió en el Workout,
        // si no la del programa. Vacía no se escribe (P09-exercise-variants.md §5.1).
        const todayVariant = (exerciseId, programVariant) => {
          const today = activeSession.variants ?? {};
          const v = Object.prototype.hasOwnProperty.call(today, exerciseId) ? today[exerciseId] : programVariant;
          return isEmptyVariant(v) ? {} : { variant: v };
        };

        // Cada serie dice de qué fila de la rx salió (hoy siempre la 0, P24-04).
        // La fila de cada serie sale de su posición en lo pedido (P24 §4.4); el Workout
        // no la guarda en la serie. Antes de filtrar las vacías, o se corren los índices.
        const withRow = (sets, rows) => sets.map((s, i) => ({ ...s, row: s.row ?? (rows?.length ? rowOfSet(rows, i) : 0) }));

        // ── Free session — no template, only ad-hoc exercises ─────────────────
        if (activeSession.templateId === '__free__') {
          const adHoc = activeSession.adHocExercises ?? [];
          const hasData = adHoc.some((a) =>
            a.setsState.some((s) => s.weight !== '' || s.reps !== '' || s.time !== '' || s.done)
          );
          // Un bloque empezado ES sesión, aunque no se registrara ninguna serie.
          const freeBlocksLog = blocksLogFrom(
            activeSession.freeBlocks, activeSession.blockState ?? {}, Date.now(),
          );
          if (!hasData && freeBlocksLog.length === 0) return { ok: false, error: 'Sin datos registrados' };
          const freeNotes = activeSession.exerciseNotes ?? {};
          const logEntry = {
            id:                generateId('log'),
            sessionTemplateId: '__free__',
            sessionName:       activeSession.freeSessionName?.trim() || null,
            free:              true,
            stageId:           null,
            timestamp:         Date.now(),
            duration:          activeSession.startedAt ? Date.now() - activeSession.startedAt : 0,
            notes:             activeSession.notes ?? '',
            bodyWeight:        get().profile.bodyWeight ?? null,
            ...(freeBlocksLog.length > 0 ? { blocks: freeBlocksLog } : {}),
            // La config va al log porque es lo que la plantilla congela (§7.4):
            // sin ella, repetir una sesión libre recuperaba los ejercicios pero
            // no el objetivo que les habías puesto.
            exercises:         adHoc.map((a) => ({
              exerciseId: a.exerciseId, isAdHoc: true, sets: withRow(a.setsState, a.config?.rows),
              ...adHocLogFields(a.config, get().getEffectiveLibrary()[a.exerciseId], a.setsState.length),
              ...todayVariant(a.exerciseId, a.config?.variant),
              ...(freeNotes[a.exerciseId]?.trim() ? { note: freeNotes[a.exerciseId].trim() } : {}),
            })),
          };
          set((s) => ({
            workoutLog:    [...s.workoutLog, logEntry],
            activeSession: INITIAL_ACTIVE_SESSION,
            ui:            { ...s.ui, homeTab: 'session' },
          }));
          return finish(logEntry.id);
        }

        // ── Regular template session ───────────────────────────────────────────
        const template = getEffectiveTemplate(activeSession.templateId);
        if (!template) return { ok: false, error: 'Template no encontrado' };

        // Lo que la tarjeta pinta en gris (el objetivo del entrenador o la última
        // sesión, P18 §5) es lo que se da por hecho en un campo vacío: el mismo
        // relleno que hace ✓ en `ExerciseCard`, y por eso sale de la misma
        // `planSet`. Sin él, una serie con peso y
        // RPE escritos y las reps en gris se guardaba SIN reps, y la progresión
        // por esfuerzo no podía calcular nada (QA P48). El RPE y el resto se
        // conservan.
        // Lo preparado (P24-06): la cabeza de la cola, del cliente si le entreno yo.
        // Solo la gasta un entreno con fecha igual o posterior a su envío (o creación).
        const overridesMap = forClient ? get().clients[forClient]?.nextOverrides : get().clientSync.pendingOverrides;
        const sessionOverride = headAt(overridesMap?.[activeSession.templateId], savedAt);
        const library = get().getEffectiveLibrary();
        function resolveSet(s, plan) {
          const fill = (k) => (s[k] !== '' && s[k] != null ? s[k] : plan[k].value);
          // Algo escrito a mano en la serie (el RPE también) o ✓ → la serie está
          // hecha y lo que quede en gris se da por bueno. Una serie sin tocar no.
          const typed = ['weight', 'reps', 'time', 'rpe'].some((k) => s[k] !== '' && s[k] != null);
          if (!typed && !s.done) return s;
          const r = { ...s, weight: fill('weight'), reps: fill('reps'), time: fill('time') };
          // Solo el RPE y nada en gris que completar: no hay serie que guardar.
          if (r.weight === '' && r.reps === '' && r.time === '') return s;
          return { ...r, done: true };
        }

        const sessionExNotes = activeSession.exerciseNotes ?? {};
        const exNote = (exerciseId) =>
          sessionExNotes[exerciseId]?.trim() ? { note: sessionExNotes[exerciseId].trim() } : {};

        // Sesión libre guardada (T06-free-sessions.md §4.2): la entrada lo dice ella misma.
        const isFreeTpl = !template.programId;
        const ownerProgramForLinks = template?.programId ? programs[template.programId] : null;
        const exercises = template.exercises
          .map((exConfig) => {
            const { exerciseId, restSec, variant } = exConfig;
            const rx = resolveRx(exConfig, library[exerciseId], { patch: sessionOverride?.exercises?.[exerciseId] });
            const setsData = activeSession.setsState[exerciseId] ?? [];
            // Linked exercises autofill from the group's latest performance
            // (any session of the group), not just this template's. Las tres
            // últimas, como en la tarjeta: Por esfuerzo promedia el 1RM (§6.5).
            const recent = recentExerciseRefs({
              workoutLog,
              program:     ownerProgramForLinks,
              templateId:  activeSession.templateId,
              exConfig,
              getTemplate: get().getEffectiveTemplate,
            }, 3).map((r) => r.exercise);
            const lastSets = recent[0]?.sets ?? [];
            // El mismo chip que enseña la tarjeta (el texto no importa aquí).
            const chip = progressionChip(rx.prepared ? { ...exConfig, rows: rx.rows.map((r) => ({ ...r, kg: undefined })) } : exConfig, library[exerciseId], recent, () => '', { logs: workoutLog, at: savedAt });
            const plan = (i) => planSet({
              lastSets, rx, index: i,
            });
            const resolved = withRow(setsData.map((s, i) => resolveSet(s, plan(i))), rx.rows);
            const validSets = resolved.filter((s) => s.weight !== '' || s.reps !== '' || s.time !== '' || s.done);
            if (validSets.length === 0) return null;
            const prepared = rx.prepared && isPrepared(sessionOverride?.exercises?.[exerciseId]);
            return {
              exerciseId, sets: validSets, restSec, ...exNote(exerciseId),
              // Lo que se pidió ese día (§4.4): con eso se juzga el entreno, no con lo de hoy.
              // Incluye la meta de Reps y Tiempo (P18 §4.2), que se queda fija hasta
              // alcanzarla, y si era descarga (no cuenta para la media del 1RM, §6.5).
              rx: logRx(rx, { kgs: chip?.rows?.map((r) => r.kg), ref: chip?.oneRm ?? chip?.e1rm, goal: chip?.goal }),
              source: isFreeTpl ? 'free' : prepared ? 'prepared' : 'program',
              // Cómo se hizo: solo informa y se filtra (P09-exercise-variants.md §2.4).
              ...todayVariant(exerciseId, variant),
            };
          })
          .filter(Boolean);

        const blocksLog = blocksLogFrom(template.blocks, activeSession.blockState ?? {}, Date.now());

        // A block-only session (metcon day, no strength data) is still a session.
        if (exercises.length === 0 && blocksLog.length === 0) {
          return { ok: false, error: 'Sin datos registrados' };
        }

        // Tag the entry if the trainer had prescribed targets for this session.
        // Solo en mi móvil de cliente: una prescripción no es para el entreno
        // que apunta un entrenador.
        const wasAdapted = !forClient && !!sessionOverride;

        const logEntry = {
          id: generateId('log'),
          sessionTemplateId: activeSession.templateId,
          sessionName: isFreeTpl ? (template.name?.trim() || null) : template.name,
          ...(isFreeTpl ? { free: true } : {}),
          stageId: null,   // abajo, si el programa tiene etapas
          timestamp: savedAt,
          // En modo registro el reloj no mide nada: la duración estimada de la
          // sesión, que es la que usa la carga interna. ponytail: estimada, no
          // medida; si la carga de estos clientes sale rara, pedirla en el recap.
          duration: activeSession.logOnly
            ? sessionStats(template, get().getEffectiveLibrary()).minutes * 60000
            : activeSession.startedAt ? Date.now() - activeSession.startedAt : 0,
          notes: activeSession.notes ?? '',
          // Sellado (progresion-clara §9.2): el peso que el recap enseñaría. El
          // mío, o el último que se apuntó al cliente; nunca el mío para él.
          bodyWeight: forClient
            ? ([...workoutLog].reverse().find((e) => e.bodyWeight != null)?.bodyWeight ?? null)
            : (get().profile.bodyWeight ?? null),
          // Full planned volume of the template — skipped exercises drop out of
          // `exercises`, so the recap can't reconstruct the plan without this.
          plannedSets: template.exercises.reduce((a, ex) => a + exSets(ex), 0),
          ...(wasAdapted ? { adapted: true } : {}),
          ...(blocksLog.length > 0 ? { blocks: blocksLog } : {}),
          exercises: [
            ...exercises,
            ...(activeSession.adHocExercises ?? []).map((adHoc) => ({
              exerciseId: adHoc.exerciseId, isAdHoc: true, sets: withRow(adHoc.setsState, adHoc.config?.rows),
              ...adHocLogFields(adHoc.config, library[adHoc.exerciseId], adHoc.setsState.length),
              ...todayVariant(adHoc.exerciseId, adHoc.config?.variant),
              ...exNote(adHoc.exerciseId),
            })),
          ],
        };

        // Progreso de etapa. Guardar es el ÚNICO escritor de las fechas de
        // inicio (P08-weeks-model.md §3.2): la primera sesión de la etapa la
        // empieza. Solo cuenta una sesión de la etapa en la que se está; la
        // regla vive en `recordSession` para que el espejo del entrenador no
        // pueda desviarse de ella.
        //
        // Todo programa del store tiene etapas —`ensureStages` corre al
        // rehidratar y en las dos puertas de importación—, así que no hay rama
        // para programas sin ellas.
        const ownerProgramId = template?.programId;
        const ownerProgram = ownerProgramId ? programs[ownerProgramId] : null;
        let stageUpdate = null;
        if (ownerProgram?.stages?.length > 0) {
          // Con cliente: el progreso que se ve en su ficha. Sin app no tiene
          // blob, así que es el del propio programa, que es donde se escribe.
          const progress = athleteProgress(ownerProgram, forClient ? clients[forClient] : null);
          const inCurrentStage = (ownerProgram.stages[progress.currentStageIndex]?.days ?? [])
            .some((d) => d.sessionTemplateId === activeSession.templateId);
          // Una sesión apuntada tarde arranca la etapa el día que se entrenó.
          const patch = recordSession(progress, { inCurrentStage, today: localDay(savedAt) });
          if (inCurrentStage) stageUpdate = { programId: ownerProgramId, patch };
          // La etapa en la que se hizo (§4.4); null si no tiene `id`.
          logEntry.stageId = ownerProgram.stages[progress.currentStageIndex]?.id ?? null;
        }

        set((s) => ({
          ...(forClient
            // Ordenado por fecha: una sesión apuntada tarde cae en su día.
            ? { clientLogs: { ...s.clientLogs, [forClient]: mergeClientLog(s.clientLogs[forClient], [logEntry]) } }
            : { workoutLog: [...s.workoutLog, logEntry], ui: { ...s.ui, homeTab: 'session' } }),
          activeSession: INITIAL_ACTIVE_SESSION,
          // Gasta la cabeza de lo preparado para esta sesión, si la había (P24-06).
          ...(sessionOverride ? (forClient
            ? patchClient(s, forClient, (c) => ({
              nextOverrides: consumeOverride(c.nextOverrides, activeSession.templateId),
              // Con app, su hueco aún lo tiene: el próximo envío lo quita (P24-06).
              ...(c.slotId ? { overridesDirty: true } : {}),
            }))
            : { clientSync: { ...s.clientSync, pendingOverrides: consumeOverride(s.clientSync.pendingOverrides, activeSession.templateId) } }) : {}),
          ...(stageUpdate ? {
            programs: {
              ...s.programs,
              [stageUpdate.programId]: applyProgress(s.programs[stageUpdate.programId], stageUpdate.patch),
            },
          } : {}),
        }));

        return finish(logEntry.id);
      },

      discardSession: () => {
        get().stopRestTimer();
        set({ activeSession: INITIAL_ACTIVE_SESSION });
        get().navigate('home');
      },

      // ══════════════════════════════════════════════════════════════════════
      // WORKOUT LOG
      // ══════════════════════════════════════════════════════════════════════

      deleteLogEntry: (logId) =>
        set((state) => ({
          workoutLog: state.workoutLog.filter((e) => e.id !== logId),
          deletedLogIds: { ...state.deletedLogIds, ...tombstonesFor(state, state.workoutLog.filter((e) => e.id === logId)) },
        })),

      /**
       * Post-session feedback captured in the recap (the entry is already saved
       * when that screen opens, so this patches it by id).
       *
       *   sessionRpe  0-10, how hard the WHOLE session felt (Foster's CR-10) —
       *               a different construct from the per-set RPE, which rates a
       *               single set. Feeds the session load (sRPE × minutes).
       *   bodyWeight  kg. Also becomes profile.bodyWeight so the next recap can
       *               prefill it, and so bodyweight exercises stop counting 0.
       *
       * Both are optional and patched independently — passing only one leaves
       * the other untouched.
       */
      setSessionFeedback: (logId, { sessionRpe, bodyWeight, notes } = {}, clientId = null) =>
        set((state) => {
          const patch = (e) => (
            e.id !== logId ? e : {
              ...e,
              updatedAt: Date.now(),
              ...(sessionRpe  !== undefined ? { sessionRpe }  : {}),
              ...(bodyWeight  !== undefined ? { bodyWeight }  : {}),
              // La nota del entreno se corrige en el recap (U09-pulido-ui.md §2).
              ...(notes       !== undefined ? { notes }       : {}),
            }
          );
          // El recap del entreno de un cliente escribe en SU entrada, y su peso
          // no es el mío: `profile.bodyWeight` no se toca.
          if (clientId) {
            return { clientLogs: { ...state.clientLogs, [clientId]: (state.clientLogs[clientId] ?? []).map(patch) } };
          }
          return {
            workoutLog: state.workoutLog.map(patch),
            ...(bodyWeight !== undefined && bodyWeight !== null
              ? { profile: { ...state.profile, bodyWeight } }
              : {}),
          };
        }),

      /**
       * Borrado en bloque del historial personal. Destructivo y sin deshacer —
       * la UI confirma y recuerda exportar antes.
       *
       *   'all'          → todo.
       *   'off_program'  → lo que NO pertenece al programa activo. Las sesiones
       *                    libres cuentan como ajenas, que es justo lo que se
       *                    quiere limpiar (pruebas, semillas, sueltas) — salvo
       *                    las que sustituyen a una sesión: esas son del
       *                    programa (T06-free-sessions.md §8).
       *
       * Devuelve cuántas se borraron, para el toast.
       */
      clearWorkoutLog: (scope) => {
        // Un scope que no se reconoce no borra: es una operación destructiva sin
        // deshacer, y el default de `keep` es "no conservar nada". Un typo o un
        // ámbito nuevo añadido más adelante se llevaba el historial entero.
        if (scope !== 'all' && scope !== 'off_program') return 0;

        const { workoutLog, profile, programs } = get();
        let keep = [];
        if (scope === 'off_program') {
          const active = programs[profile.activeProgramId];
          const ids = new Set(allProgramDays(active).map((d) => d.sessionTemplateId));
          // Sin programa activo no hay nada "del programa": no borrar nada a
          // ciegas, que sería equivalente a un borrado total por sorpresa.
          if (ids.size === 0) return 0;
          keep = workoutLog.filter((e) => ids.has(programTemplateOf(e)));
        }
        const removed = workoutLog.length - keep.length;
        if (removed > 0) {
          const kept = new Set(keep);
          set((s) => ({
            workoutLog: keep,
            deletedLogIds: { ...s.deletedLogIds, ...tombstonesFor(s, workoutLog.filter((e) => !kept.has(e))) },
          }));
        }
        return removed;
      },

      /** Deletes an entry from a client's separated history (trainer side). */
      deleteClientLogEntry: (clientId, logId) =>
        set((state) => ({
          clientLogs: {
            ...state.clientLogs,
            [clientId]: (state.clientLogs[clientId] ?? []).filter((e) => e.id !== logId),
          },
          deletedClientLogIds: { ...state.deletedClientLogIds, [logId]: Date.now() },
        })),

      getLastSession: (templateId) => {
        const { workoutLog } = get();
        return workoutLog
          .filter((e) => e.sessionTemplateId === templateId)
          .sort((a, b) => b.timestamp - a.timestamp)[0] ?? null;
      },

      getExerciseLogs: (exerciseId, limit = 6) => {
        const { workoutLog } = get();
        return workoutLog
          .filter((log) => log.exercises.some((e) => e.exerciseId === exerciseId))
          .sort((a, b) => a.timestamp - b.timestamp)
          .slice(-limit)
          .map((log) => ({
            timestamp: log.timestamp,
            exercise: log.exercises.find((e) => e.exerciseId === exerciseId),
          }));
      },

      // ══════════════════════════════════════════════════════════════════════
      // REST TIMER
      // ══════════════════════════════════════════════════════════════════════

      startRestTimer: (seconds, exerciseName) => {
        // Modo registro: apuntar lo que ya pasó no descansa. Una sola guarda
        // aquí cubre las series, el calentamiento y cualquier llamada futura.
        if (get().activeSession.logOnly) return;
        // Clean up any previous timer
        const { _restInterval, _appStateSub } = get();
        if (_restInterval) clearInterval(_restInterval);
        if (_appStateSub) _appStateSub.remove();

        const endAt = Date.now() + seconds * 1000;

        set((s) => ({
          ui: {
            ...s.ui,
            restTimer: { active: true, remaining: seconds, total: seconds, exerciseName, endAt },
          },
        }));

        // Show chronometer notification once — notifee handles the ticking natively,
        // so it stays correct while minimized without any per-second re-post.
        // Schedule OS-level "done" notification — fires even if the app is killed.
        showCountdownNotification(exerciseName, endAt).catch(() => {});
        scheduleOsDoneNotification(seconds, exerciseName).catch(() => {});

        // Helper: fire the "done" side-effects when the timer expires
        function fireDone() {
          cancelScheduledDoneNotification().catch(() => {}); // cancel OS notification (timer ended in foreground)
          dismissCountdownNotification().catch(() => {});
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          get().showToast(i18n.t('storeToasts.nextSet'), 2200, 'neutral');
        }

        // AppState listener: re-sync when the app comes back to the foreground.
        // setInterval is throttled/paused in the background (especially in Expo Go),
        // so we recalculate remaining from the absolute endAt timestamp on resume.
        const appStateSub = AppState.addEventListener('change', (nextState) => {
          if (nextState !== 'active') return;
          const { ui } = get();
          if (!ui.restTimer.active) return; // timer was already stopped

          const remaining = Math.max(0, Math.round((ui.restTimer.endAt - Date.now()) / 1000));

          if (remaining <= 0) {
            // Timer expired while we were in the background
            const { _restInterval: iv, _appStateSub: sub } = get();
            if (iv) clearInterval(iv);
            if (sub) sub.remove();
            set((s) => ({
              _restInterval: null,
              _appStateSub: null,
              ui: { ...s.ui, restTimer: { ...s.ui.restTimer, active: false, remaining: 0 } },
            }));
            fireDone();
          } else {
            // Still running — just correct the in-app counter. The notification
            // chronometer is native and stayed correct on its own.
            set((s) => ({
              ui: { ...s.ui, restTimer: { ...s.ui.restTimer, remaining } },
            }));
          }
        });

        // Tick every second. Uses endAt (wall-clock) instead of decrementing so any
        // background pause is automatically corrected when the interval resumes.
        const interval = setInterval(() => {
          const { ui } = get();
          const remaining = Math.max(0, Math.round((ui.restTimer.endAt - Date.now()) / 1000));

          if (remaining <= 0) {
            const { _appStateSub: sub } = get();
            if (sub) sub.remove();
            clearInterval(get()._restInterval);
            set((s) => ({
              _restInterval: null,
              _appStateSub: null,
              ui: { ...s.ui, restTimer: { ...s.ui.restTimer, active: false, remaining: 0 } },
            }));
            fireDone();
            return;
          }

          // Drive the in-app countdown/bar. The notification chronometer is
          // native, so there's nothing to push to it each second.
          set((s) => ({
            ui: { ...s.ui, restTimer: { ...s.ui.restTimer, remaining } },
          }));
        }, 1000);

        set({ _restInterval: interval, _appStateSub: appStateSub });
      },

      stopRestTimer: () => {
        const { _restInterval, _appStateSub } = get();
        if (_restInterval) clearInterval(_restInterval);
        if (_appStateSub) _appStateSub.remove();
        set((s) => ({
          _restInterval: null,
          _appStateSub: null,
          ui: { ...s.ui, restTimer: { active: false, remaining: 0, total: 0, exerciseName: '', endAt: 0 } },
        }));
        dismissCountdownNotification().catch(() => {});
        cancelScheduledDoneNotification().catch(() => {});
      },

      // ══════════════════════════════════════════════════════════════════════
      // NAVIGATION
      // ══════════════════════════════════════════════════════════════════════

      navigate: (view) => {
        set((s) => ({ ui: { ...s.ui, view } }));
        // Delegate to React Navigation via the imperative ref
        navigateTo(view);
      },

      // ══════════════════════════════════════════════════════════════════════
      // TOAST
      // ══════════════════════════════════════════════════════════════════════

      // `action` = { label, onPress } → toast con botón (Deshacer, P16-07): recibe toques.
      showToast: (msg, duration = 2200, type = 'success', action) => {
        const id = generateId('toast');
        set((s) => ({ ui: { ...s.ui, toast: { msg, id, type, duration, ...(action ? { action } : {}) } } }));
        setTimeout(() => {
          const { ui } = get();
          if (ui.toast?.id === id) {
            set((s) => ({ ui: { ...s.ui, toast: null } }));
          }
        }, duration);
      },

      hideToast: () => set((s) => ({ ui: { ...s.ui, toast: null } })),

      // ── External file import (intent / share) ─────────────────────────────────
      // App.js calls setPendingExternalImport when the OS opens a .fitdata file.
      // AppHeader watches it and shows ImportModal so the user can choose sections.
      setPendingExternalImport: ({ rawContent, fileName }) =>
        set({ pendingExternalImport: { rawContent, fileName } }),
      clearPendingExternalImport: () =>
        set({ pendingExternalImport: null }),

      setPendingInviteCode: (code) => set({ pendingInviteCode: code }),
      clearPendingInviteCode: () => set({ pendingInviteCode: null }),

      // ══════════════════════════════════════════════════════════════════════
      // EXPORT / SHARE (Native)
      // ══════════════════════════════════════════════════════════════════════

      // ── Export ────────────────────────────────────────────────────────────────

      exportFullBackup: async () => {
        const fileName = `fc-backup-${new Date().toISOString().split('T')[0]}.fitdata`;
        const json     = buildBackupJson(get());

        try {
          if (Platform.OS === 'android') {
            const SAF   = FileSystem.StorageAccessFramework;
            const perms = await SAF.requestDirectoryPermissionsAsync();
            if (!perms.granted) return;
            const fileUri = await SAF.createFileAsync(
              perms.directoryUri, fileName, 'application/x-fitdata',
            );
            await FileSystem.writeAsStringAsync(fileUri, json, { encoding: FileSystem.EncodingType.UTF8 });
          } else {
            const fileUri = FileSystem.documentDirectory + fileName;
            await FileSystem.writeAsStringAsync(fileUri, json, { encoding: FileSystem.EncodingType.UTF8 });
          }
          get().showToast(i18n.t('storeToasts.fileExported'));
        } catch (e) {
          if (!e?.message?.includes('cancel') && !e?.message?.includes('Cancel')) {
            get().showToast(i18n.t('errors.exportFailed'), 2200, 'error');
          }
        }
      },

      // Era una copia literal de `_buildProgramJson` + `exportSpecificProgram`,
      // con su propio `version: '2'` que nadie actualizó al extraer el helper.
      exportProgramWithLog: async () => {
        const { profile, programs } = get();
        if (!programs[profile.activeProgramId]) {
          get().showToast(i18n.t('errors.noProgramToExport'), 2200, 'error');
          return;
        }
        await get().exportSpecificProgram(profile.activeProgramId, true);
      },

      // ── Build program JSON payload (shared helper) ──────────────────────────

      /** Firma de lo que `uploadProgramToClient` subiría ahora; null sin programa. */
      _programSig: (programId) => {
        const payload = get()._buildProgramJson(programId, false);
        return payload ? programSignature(JSON.parse(payload.json)) : null;
      },

      _buildProgramJson: (programId, withLog = false) => {
        const s = get();
        const { programs, sessionTemplates, customExercises, workoutLog, clientLogs } = s;
        const program = programs[programId];
        if (!program) return null;

        const tplIds = programTemplateIds(program);
        const relTpl = {};
        tplIds.forEach((id) => {
          if (sessionTemplates[id]) relTpl[id] = sessionTemplates[id];
        });
        // Las sesiones libres del cliente viajan con su programa, con el mismo
        // id en los dos móviles (C06-group-classes.md §4.4). Solo si hay alguna: con
        // la clave vacía cambiaría la firma de todos los clientes ya enviados.
        const freeSessions = program.owner !== 'me'
          ? Object.fromEntries(Object.values(sessionTemplates)
            .filter((tpl) => !tpl.programId && tpl.owner === program.owner)
            .map((tpl) => [tpl.id, tpl]))
          : {};
        const hasFree = Object.keys(freeSessions).length > 0;
        const usedExIds = new Set(
          [...Object.values(relTpl), ...Object.values(freeSessions)]
            .flatMap((t) => [
              ...(t.exercises ?? []).map((e) => e.exerciseId),
              ...(t.blocks ?? []).flatMap((b) => (b.movements ?? []).map((m) => m.exerciseId)),
            ])
        );
        const relCustom = {};
        Object.entries(customExercises ?? {}).forEach(([id, def]) => {
          if (usedExIds.has(id)) relCustom[id] = def;
        });
        // El historial de un programa vive en el cajón de su dueño. Esto miraba
        // sólo `workoutLog`, así que exportar el programa de un cliente "con
        // historial" daba un fichero con la lista vacía. Siempre y en silencio.
        const ownerLog = program.owner === 'me' ? workoutLog : (clientLogs[program.owner] ?? []);
        const log = withLog ? ownerLog.filter((e) => tplIds.has(e.sessionTemplateId)) : [];

        const safeName = program.name
          .replace(/[^a-zA-Z0-9áéíóúñ\s-]/g, '')
          .replace(/\s+/g, '-').toLowerCase();

        return {
          json: JSON.stringify({
            version: '4',
            exportType: withLog ? 'program_with_log' : 'program',
            exportDate: new Date().toISOString().split('T')[0],
            appName: 'Budi',
            // El receptor recibe SIEMPRE un programa suyo: `owner` es semántica
            // del dispositivo, no una identidad global, y esa es la propiedad
            // que hace que el protocolo con el cliente no necesite nada más.
            // `kind` se fuerza porque un fichero de programa suelto no tiene
            // casilla "Plantillas" por la que entrar (`ImportModal` mira
            // `data.programs`, y aquí va `data.program`).
            program: { ...program, owner: 'me', kind: 'program', status: 'active' },
            sessionTemplates: relTpl,
            ...(hasFree ? { freeSessions } : {}),
            customExercises: relCustom,
            workoutLog: log,
          }, null, 2),
          safeName,
          programName: program.name,
        };
      },

      // Export a program — Android: SAF (user picks folder, e.g. Downloads)
      //                    iOS: write to documentDirectory (Files app / iTunes)
      exportSpecificProgram: async (programId, withLog = false) => {
        const payload = get()._buildProgramJson(programId, withLog);
        if (!payload) return;
        const suffix   = withLog ? '-con-historial' : '';
        const fileName = payload.safeName + suffix + '.fitdata';
        try {
          if (Platform.OS === 'android') {
            const SAF   = FileSystem.StorageAccessFramework;
            const perms = await SAF.requestDirectoryPermissionsAsync();
            if (!perms.granted) return; // user cancelled picker
            const fileUri = await SAF.createFileAsync(
              perms.directoryUri, fileName, 'application/x-fitdata',
            );
            await FileSystem.writeAsStringAsync(fileUri, payload.json, {
              encoding: FileSystem.EncodingType.UTF8,
            });
          } else {
            const fileUri = FileSystem.documentDirectory + fileName;
            await FileSystem.writeAsStringAsync(fileUri, payload.json, {
              encoding: FileSystem.EncodingType.UTF8,
            });
          }
          get().showToast(i18n.t('storeToasts.fileExported'));
        } catch (e) {
          // ignore user-cancel from the directory picker
          if (!e?.message?.includes('cancel') && !e?.message?.includes('Cancel')) {
            get().showToast(i18n.t('errors.exportFailed'), 2200, 'error');
          }
        }
      },

      // Share a program via the OS share sheet (WhatsApp, email, etc.)
      shareSpecificProgram: async (programId, withLog = false) => {
        const payload = get()._buildProgramJson(programId, withLog);
        if (!payload) return;
        const suffix = withLog ? '-con-historial' : '';
        try {
          const fileUri = FileSystem.cacheDirectory + payload.safeName + suffix + '.fitdata';
          await FileSystem.writeAsStringAsync(fileUri, payload.json, { encoding: FileSystem.EncodingType.UTF8 });
          if (await Sharing.isAvailableAsync()) {
            await Sharing.shareAsync(fileUri, {
              mimeType: 'application/x-fitdata',
              dialogTitle: payload.programName + (withLog ? ' + historial' : ''),
            });
          } else {
            get().showToast(i18n.t('errors.shareUnavailable'), 2200, 'neutral');
          }
        } catch {
          get().showToast(i18n.t('errors.shareFailed'), 2200, 'error');
        }
      },

      // ── Import ────────────────────────────────────────────────────────────────

      /**
       * `known` (C10-06): `Map(local_id → alive)` de lo que la cuenta conoce, de `trainer_known_clients()`.
       * Solo lo necesita la parte de clientes con la cuenta puesta, y sin él esa parte no añade nada.
       * `restoreBackup` es quien lo pregunta; esta acción sigue siendo síncrona.
       * Devuelve `{ ok, added, kept, replaced, account }` (clientes que entran, los de la copia que se dejaron,
       * los del móvil que se quitaron, y si la parte de clientes se resolvió con cuenta).
       */
      importData: (data, sections, { silent = false, known = null } = {}) => {
        // Ids de antes de juntar los ejercicios repetidos (P09-exercise-variants.md
        // §3.3): un backup viejo, o el programa de un entrenador sin actualizar.
        migrateExerciseRefs(data, get().getEffectiveLibrary());
        data = { ...data, ...migratePersistedExConfigs(data, get().getEffectiveLibrary()) };   // P24-03, como arriba
        // Lo preparado de un backup viejo → cola de uno (P24-06).
        if (data.clients) {
          data = { ...data, clients: Object.fromEntries(Object.entries(data.clients).map(([id, c]) => [id, c?.nextOverrides ? { ...c, nextOverrides: migrateOverrides(c.nextOverrides) } : c])) };
        }
        // Sin cuenta, la parte de clientes reemplaza a los del móvil (C10-06): sus congelados se van con ellos.
        const replacingClients = !!sections.clients && !get().trainerSync.userId;
        const summary = { added: 0, kept: 0, replaced: 0, account: false };
        // Lo de entreno de un cliente congelado no se pisa (E43, R-E2). Las fichas de clientes ya no se
        // pisan nunca (C10-06: o se reemplazan todas, o las que están no se tocan).
        if (data.sessionTemplates && !replacingClients) {
          data = { ...data, sessionTemplates: Object.fromEntries(Object.entries(data.sessionTemplates).filter(([id, t]) => !get()._isFrozenOwned(id) && !get()._isFrozenOwned(t.programId))) };
        }
        // §3.4 bis, regla 1: si el id del programa suelto ya existe aquí y es
        // de OTRO dueño, esto es una copia, no una actualización. Sin esto,
        // importar como propio el programa de un cliente se lo quita — su ficha
        // lo lista por `owner`, así que desaparecería de ella y su activo se
        // quedaría colgando. La condición es "existe Y otro dueño": en un móvil
        // nuevo no hay nada con que chocar, y la restauración conserva ids,
        // historial y contadores.
        if (data.program) {
          const incoming = normalizeIncomingProgram(data.program);
          const local    = get().programs[incoming.id];
          data = { ...data, program: incoming };
          if (local && local.owner !== incoming.owner) data = reidProgramFile(data);
        }

        // Un backup puede traer programas de v1/v2 (con `mode`/`clientId`) y sin
        // `stages`. Se normalizan aquí, y así ninguna de las tres ramas de abajo
        // tiene que saberlo.
        const allFilePrograms = Object.fromEntries(
          Object.entries({
            ...(data.programs ?? {}),
            ...(data.program ? { [data.program.id]: data.program } : {}),
          }).map(([id, p]) => [id, normalizeIncomingProgram(p)]),
        );
        // El programa "suelto" viene de otro dispositivo; los de `data.programs`
        // son el backup del propio. Sólo al primero se le conserva la posición
        // del atleta (regla 2): restaurar un backup tiene que devolver lo que
        // el backup dice.
        const singleId = data.program?.id ?? null;

        // Dos predicados de UN campo, mutuamente excluyentes por construcción. Los programas de
        // clientes entran por la parte de clientes, por su dueño (C10-06), no por un predicado.
        // Antes cada rama reescribía el `mode` de lo que dejaba pasar para que
        // no se colara en la de al lado, y un programa podía satisfacer dos.
        const isMine     = (p) => p.owner === 'me' && p.kind !== 'template';
        const isTemplate = (p) => p.kind === 'template';

        set((s) => {
          // La foto del editor de programa queda obsoleta en cuanto esto escribe
          // `programs`/`sessionTemplates`: cancelar después revertía la
          // actualización recién aplicada mientras `clientSync.lastProgramImportedAt`
          // seguía avanzado, así que el entrenador no volvía a ofrecerla nunca.
          // Sin foto, cancelar simplemente sale (fallo 12).
          const updates = { _editSnapshot: null };

          // "Reemplazar plantillas" define sobre qué conjunto se construye TODO
          // el mapa de programas, así que se decide una sola vez y aquí. Cuando
          // cada rama elegía su propia base, la primera en escribir ganaba: la
          // de programas corre antes y arranca de `s.programs`, con las
          // plantillas viejas dentro, y reemplazar se degradaba a combinar.
          const replacingTemplates = sections.templates && (sections.templatesMode ?? 'merge') === 'replace';
          const basePrograms = replacingTemplates
            ? Object.fromEntries(Object.entries(s.programs ?? {}).filter(([, p]) => !isTemplate(p)))
            : s.programs;

          const needsTemplateData = sections.program || sections.clients || sections.templates;
          if (needsTemplateData) {
            updates.sessionTemplates = mergeFileSessions(s.sessionTemplates, data);
          }
          // Las sesiones libres que manda el entrenador (C06-group-classes.md §4.4)
          // se SUSTITUYEN enteras: las que borró desaparecen. Llegan como mías
          // (`owner: 'me'`, igual que el programa) y marcadas `fromTrainer`,
          // que es lo que les quita EDITAR. Sin la clave, solo se retiran si
          // vienen del mismo programa: es que las borró todas; el programa de
          // un amigo no se lleva las de tu entrenador.
          if (sections.program && data.program) {
            const incomingFree = data.freeSessions ?? null;
            const fromProgram  = data.program.id;
            const drop = (tpl) => tpl.fromTrainer && (incomingFree || tpl.fromProgramId === fromProgram);
            const base = updates.sessionTemplates ?? s.sessionTemplates;
            updates.sessionTemplates = {
              ...Object.fromEntries(Object.entries(base).filter(([, tpl]) => !drop(tpl))),
              ...Object.fromEntries(Object.values(incomingFree ?? {}).map((tpl) => [tpl.id, {
                ...tpl, owner: 'me', programId: null, onHome: true,
                fromTrainer: true, fromProgramId: fromProgram,
              }])),
            };
          }
          if (sections.program) {
            const personalPrograms = {};
            Object.entries(allFilePrograms).forEach(([id, p]) => {
              if (!isMine(p)) return;
              const incoming = { ...p, status: 'active' };
              const local    = id === singleId ? s.programs[id] : null;
              // §3.4 bis, regla 2: la posición es del atleta, no del emisor. Un
              // programa que llega trae los contadores de quien lo mandó (los
              // del entrenador, normalmente a cero). El canal conectado ya lo
              // hacía en `applyPendingProgramUpdate`; aquí lo hereda también
              // quien importa el fichero a mano — el cliente de WhatsApp perdía
              // su progreso y su etapa en cada actualización.
              personalPrograms[id] = local
                ? applyProgress(incoming, mergeProgressOnImport({
                  blob:           progressBlob(local),
                  program:        incoming,
                  lastActivation: local.stageActivatedAt ?? null,
                }))
                : incoming;
            });
            const savedActiveId = data.profile?.activeProgramId;
            const firstId = (savedActiveId && personalPrograms[savedActiveId])
              ? savedActiveId
              : Object.keys(personalPrograms)[0] ?? null;
            const merged = { ...(updates.programs ?? basePrograms), ...personalPrograms };
            if (firstId) {
              // Un entrante que SUSTITUYE al activo archiva al anterior — la
              // misma regla que `restoreProgram`: un solo activo, y nada se
              // pierde en silencio. Sin esto el anterior se quedaba
              // `status: 'active'` sin ser el activo, o sea invisible: fuera de
              // Home y fuera del modal de archivados, que filtra por `status`.
              // Con el MISMO id no hay nada que archivar: es una actualización
              // en el sitio, y es el caso del programa que llega del entrenador.
              const prevId = s.profile.activeProgramId;
              const prev   = prevId && prevId !== firstId ? merged[prevId] : null;
              if (prev && prev.status !== 'archived') {
                merged[prevId] = {
                  ...prev,
                  status: 'archived',
                  archivedAt: new Date().toISOString().split('T')[0],
                };
              }
              updates.profile = { ...s.profile, activeProgramId: firstId, onboardingCompleted: true };
            }
            updates.programs = merged;
          }
          if (sections.templates) {
            const templatePrograms = {};
            Object.entries(allFilePrograms).forEach(([id, p]) => {
              if (isTemplate(p)) templatePrograms[id] = p;
            });
            // Las viejas ya están fuera de `basePrograms` si toca reemplazar.
            updates.programs = { ...(updates.programs ?? basePrograms), ...templatePrograms };
          }
          if (sections.log) {
            // Un backup de antes de P24-04 trae los entrenos en la forma vieja.
            const incoming = (data.workoutLog ?? []).map((e) => migrateLogEntry(e, updates.programs ?? s.programs));
            if (sections.logMode === 'replace') {
              // Reemplazar, no combinar: sin esto no hay forma de corregir un
              // historial ya importado, porque la fusión deduplica por id y da
              // por buena la copia vieja.
              updates.workoutLog = [...incoming].sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));
            } else {
              const currentIds = new Set(s.workoutLog.map((e) => e.id));
              const newEntries = incoming.filter((e) => !currentIds.has(e.id));
              updates.workoutLog = [...s.workoutLog, ...newEntries];
            }
          }
          // Las fichas propias no son una sección opcional del programa: son
          // sus NOMBRES. Un programa que las referencia y llega sin ellas se ve
          // como `custom_m4k2_a1b2` en la pantalla del cliente
          // (`def?.name ?? exerciseId`). Ninguna de las puertas por las que
          // entra un programa suelto —el canal del entrenador (conectar,
          // actualizar, reconectar) y el fichero de WhatsApp— pedía esta
          // casilla, así que el nombre que puso el entrenador no llegaba nunca.
          // El `??` respeta la casilla explícita del backup completo (donde
          // `data.customExercises` es la biblioteca ENTERA, no sólo lo que el
          // programa usa) y cubre por defecto a quien sólo pide `program`.
          if ((sections.customExercises ?? sections.program) && data.customExercises) {
            updates.customExercises = { ...s.customExercises, ...data.customExercises };
          }
          if (sections.customExercises) {
            // Los presets de bloque viajan con la biblioteca personal: son lo
            // mismo, contenido reutilizable del propio dispositivo, y no valen
            // una fila más en `ImportModal`. Array, no mapa: se funde por
            // `presetId` sin duplicar (fallo 25).
            const presets = data.blockPresets ?? [];
            if (presets.length) {
              const known = new Set((s.blockPresets ?? []).map((p) => p.presetId));
              updates.blockPresets = [
                ...(s.blockPresets ?? []),
                ...presets.filter((p) => !known.has(p.presetId)),
              ];
            }
            // Backups de antes de T06-free-sessions.md: sus plantillas de sesión
            // libre entran como sesiones libres de verdad (§4.5).
            if (data.freeSessionPresets?.length) {
              const lib = { ...s.exerciseLibrary, ...(updates.customExercises ?? s.customExercises) };
              updates.sessionTemplates = {
                ...(updates.sessionTemplates ?? s.sessionTemplates),
                ...freeTemplatesFromPresets(data.freeSessionPresets, lib),
              };
            }
          }
          if (sections.clients) {
            // C10-06 §8.1. Sin cuenta, la copia es la única copia de los clientes y reemplaza a los del móvil.
            // Con cuenta manda la cuenta (N-17): solo entran los que ella no ha conocido nunca (ni vivos ni
            // borrados) y que el móvil tampoco tiene; los demás no se tocan en nada (N-04, N-13).
            const account = !!s.trainerSync.userId;
            summary.account = account;
            const fileIds = Object.keys(data.clients ?? {});
            const entering = new Set(account ? (known ? fileIds.filter((id) => !known.has(id) && !s.clients[id]) : []) : fileIds);
            summary.added = entering.size;
            summary.kept = account ? fileIds.length - entering.size : 0;
            summary.replaced = account ? 0 : Object.keys(s.clients).length;

            const cards = account ? { ...s.clients } : {};
            const programs = { ...(updates.programs ?? basePrograms) };
            const sessions = { ...(updates.sessionTemplates ?? s.sessionTemplates) };
            const logs = account ? { ...s.clientLogs } : {};
            if (!account) {   // fuera los del móvil: ficha, programas, sesiones e historial
              Object.keys(s.clients).forEach((id) => {
                const mine = buildClientPrograms(s, id);
                Object.keys(mine.programs).forEach((k) => delete programs[k]);
                Object.keys(mine.sessionTemplates).forEach((k) => delete sessions[k]);
              });
              updates.profile = { ...(updates.profile ?? s.profile), freeClientIds: [] };
            }
            fileIds.forEach((id) => {
              const theirs = buildClientPrograms({ programs: allFilePrograms, sessionTemplates: data.sessionTemplates }, id);
              if (!entering.has(id)) {   // lo que la fusión de arriba trajo de los que no entran se quita, y no pisa lo del móvil
                Object.keys(theirs.sessionTemplates).forEach((k) => { if (s.sessionTemplates[k]) sessions[k] = s.sessionTemplates[k]; else delete sessions[k]; });
                return;
              }
              // De una copia solo entra contenido: la ficha entra `local`. `programIds` ya no significa nada
              // (la lista se deriva de `owner`).
              const card = cardWithoutState(data.clients[id]);
              delete card.programIds;
              cards[id] = { ...card, id, ...NO_SLOT };
              Object.assign(programs, theirs.programs);
              Object.assign(sessions, theirs.sessionTemplates);
              if (data.clientLogs?.[id]) logs[id] = mergeClientLog(logs[id], data.clientLogs[id], { programs });
            });
            updates.clients = cards;
            updates.programs = programs;
            updates.sessionTemplates = sessions;
            updates.clientLogs = logs;

            // Las etiquetas son de los clientes, así que entran con ellos. Sin
            // esto la ficha restaurada muestra `tag_a1b2c3d4` en vez del nombre.
            // Fusión por `id`: la copia local gana, que es la que el usuario ve.
            // Los alias del entrenador: fusión por clave, la copia local gana.
            if (data.exerciseAliases) {
              updates.exerciseAliases = { ...data.exerciseAliases, ...(s.exerciseAliases ?? {}) };
            }

            // Métricas propias (C11-02): como las etiquetas, la del móvil gana.
            if (data.metrics) updates.metrics = { ...data.metrics, ...(s.metrics ?? {}) };
            // Objetivos propios (C11-01): por id, la del móvil gana.
            if (data.goalRegistry?.length) {
              const known = new Set((s.goalRegistry ?? []).map((g) => g.id));
              updates.goalRegistry = [...(s.goalRegistry ?? []), ...data.goalRegistry.filter((g) => !known.has(g.id))];
            }

            const incomingTags = data.tagRegistry ?? [];
            if (incomingTags.length) {
              const knownTags = new Set((s.tagRegistry ?? []).map((tg) => tg.id));
              updates.tagRegistry = [
                ...(s.tagRegistry ?? []),
                ...incomingTags.filter((tg) => !knownTags.has(tg.id)),
              ];
            }
          }
          // Legacy backups (pre-clientLogs) mixed client entries into workoutLog.
          // Split them out using the final clients + programs of this import.
          if (sections.log && !data.clientLogs) {
            const finalPrograms = updates.programs   ?? s.programs;
            const finalLog      = updates.workoutLog ?? s.workoutLog;
            const { personalLog, clientEntries } = splitClientLogEntries(finalLog, finalPrograms);
            if (Object.keys(clientEntries).length) {
              updates.workoutLog = personalLog;
              const mergedLogs = { ...(updates.clientLogs ?? s.clientLogs) };
              Object.entries(clientEntries).forEach(([cid, entries]) => {
                mergedLogs[cid] = mergeClientLog(mergedLogs[cid], entries, { programs: finalPrograms });
              });
              updates.clientLogs = mergedLogs;
            }
          }
          return updates;
        });

        if (!silent) get().showToast(i18n.t('storeToasts.importedOk'));
        return { ok: true, ...summary };
      },

      /**
       * Restaurar una copia (Drive y archivo), C10-06 §8.1. Con la parte de clientes y la cuenta puesta,
       * primero pregunta qué clientes conoce la cuenta; sin red, `CLIENTS_NEED_NETWORK` y no se restaura
       * nada. Luego `importData` y, en el acto (N-05), se vuelve a preguntar a los dueños: huecos (esto
       * sube los añadidos), PRO, y en el móvil de un cliente conectado, el programa de su hueco.
       * Devuelve `{ added, kept, replaced, account }` para el mensaje final.
       */
      restoreBackup: async (data, sections) => {
        let known = null;
        if (sections.clients && get().trainerSync.userId) {
          try {
            get()._assertOnline();
            await _ensureTrainerSession(get().trainerSync);
            known = new Map((await knownClients()).map((r) => [r.local_id, r.alive]));
          } catch (err) {
            if (err?.code === 'TRAINER_LOGIN_NEEDED') throw err;
            console.warn('[restoreBackup] sin saber qué clientes conoce la cuenta:', err?.code, err?.message);
            throw Object.assign(new Error(i18n.t('import.clientsNeedNetwork')), { code: 'CLIENTS_NEED_NETWORK' });
          }
        }
        const { added, kept, replaced, account } = get().importData(data, sections, { silent: true, known });
        // Un programa suelto es solo contenido (se puede siempre): lo de preguntar a los dueños es de las copias.
        if (!/^full/.test(data.exportType ?? '')) return { added, kept, replaced, account };
        try {
          if (get().trainerSync.userId) await get().refreshTrainerSlots();
          await get().checkProStatus();
          // El cliente conectado vuelve a tener el programa de su hueco, aunque el local parezca igual o más nuevo.
          if (sections.program && get().clientSync.slotId && !get().clientSync.lostAt) {
            set((s) => ({ clientSync: { ...s.clientSync, lastProgramImportedAt: null } }));
            await get().checkAndPullProgramUpdates();
            get().applyPendingProgramUpdate();
          }
        } catch (err) {
          console.warn('[restoreBackup] lo restaurado ya está; faltó preguntar a los dueños:', err?.message);
        }
        return { added, kept, replaced, account };
      },

      // ══════════════════════════════════════════════════════════════════════
      // GOOGLE DRIVE BACKUP
      // ══════════════════════════════════════════════════════════════════════

      /** Writes drive config (no tokens) to SecureStore so background task can read it. */
      _syncDriveConfigToSecureStore: async () => {
        const { driveBackup } = get();

        // La tarea de fondo apunta aquí la fecha de su última subida y nadie se
        // la devolvía al store, así que este write la pisaba con la copia vieja
        // de memoria y el control de "¿ha pasado ya un día?" retrocedía: copias
        // más frecuentes de lo configurado. Gana la más reciente de las dos, y
        // de paso el store se entera de lo que subió la tarea.
        let lastBackup = driveBackup.lastBackup;
        try {
          const raw    = await SecureStore.getItemAsync('drive_backup_config');
          const remote = raw ? JSON.parse(raw).lastBackup : null;
          if (remote && (!lastBackup || new Date(remote) > new Date(lastBackup))) {
            lastBackup = remote;
            set((s) => ({ driveBackup: { ...s.driveBackup, lastBackup: remote } }));
          }
        } catch {
          // Config ilegible: se reescribe entera abajo.
        }

        const config = {
          enabled:    driveBackup.enabled,
          frequency:  driveBackup.frequency,
          lastBackup,
          folderId:   driveBackup.folderId,
        };
        await SecureStore.setItemAsync('drive_backup_config', JSON.stringify(config));
      },

      /** Called after successful OAuth — stores tokens in SecureStore, updates state. */
      connectDrive: async (email, accessToken, refreshToken) => {
        await SecureStore.setItemAsync('drive_access_token', accessToken);
        if (refreshToken) await SecureStore.setItemAsync('drive_refresh_token', refreshToken);
        // Recover the existing backup folder (or create one if first time)
        let folderId = get().driveBackup.folderId ?? null;
        try { folderId = await findOrCreateFolder(accessToken); } catch {}
        set((s) => ({
          driveBackup: { ...s.driveBackup, enabled: true, email, needsReconnect: false, folderId },
        }));
        await get()._syncDriveConfigToSecureStore();
      },

      /** Clears all Drive state and tokens. Does NOT delete files from Drive. */
      disconnectDrive: async () => {
        await SecureStore.deleteItemAsync('drive_access_token').catch(() => {});
        await SecureStore.deleteItemAsync('drive_refresh_token').catch(() => {});
        await SecureStore.deleteItemAsync('drive_backup_config').catch(() => {});
        // Legado: ya nadie escribe esta clave, pero los que actualicen la
        // tienen puesta y ocupando (fallo 4 — no cabía, además).
        await SecureStore.deleteItemAsync('drive_backup_json').catch(() => {});
        await unregisterBackupTask().catch(() => {});
        set((s) => ({
          driveBackup: {
            ...s.driveBackup,
            enabled: false, email: null, folderId: null,
            lastBackup: null, lastBackupFile: null, needsReconnect: false,
          },
        }));
      },

      /** Updates backup frequency and registers / unregisters the background task. */
      setDriveFrequency: async (frequency) => {
        set((s) => ({ driveBackup: { ...s.driveBackup, frequency } }));
        await get()._syncDriveConfigToSecureStore();
        if (frequency === 'session') {
          await unregisterBackupTask().catch(() => {});
        } else {
          await registerBackupTask().catch(() => {});
        }
      },

      /** Updates the custom name prefix used for new backup filenames. */
      setDriveBackupName: (name) => {
        set((s) => ({ driveBackup: { ...s.driveBackup, backupName: name } }));
      },

      /**
       * Wraps any Drive operation with automatic token refresh on 401.
       * Usage: await get()._withDriveToken(async (token) => { ...drive calls... })
       */
      _withDriveToken: async (fn) => {
        let token = await SecureStore.getItemAsync('drive_access_token');
        if (!token) {
          set((s) => ({ driveBackup: { ...s.driveBackup, needsReconnect: true } }));
          throw new Error('Token expirado');
        }
        try {
          return await fn(token);
        } catch (e) {
          // Por código, no por subcadena del mensaje: `driveService` lo adjunta
          // en `err.status`. Con `includes('401')` bastaba reformular un texto
          // para que el refresco dejara de dispararse, sin ruido.
          if (e?.status !== 401) throw e;
          // Token expired — try to refresh
          const refreshToken = await SecureStore.getItemAsync('drive_refresh_token');
          if (!refreshToken) {
            set((s) => ({ driveBackup: { ...s.driveBackup, needsReconnect: true } }));
            throw new Error('Token expirado');
          }
          try {
            const { access_token } = await refreshAccessToken(refreshToken, GOOGLE_CLIENT_ID);
            await SecureStore.setItemAsync('drive_access_token', access_token);
            return await fn(access_token); // retry with new token
          } catch {
            set((s) => ({ driveBackup: { ...s.driveBackup, needsReconnect: true } }));
            throw new Error('Token expirado');
          }
        }
      },

      /**
       * Serialises current store state and uploads it to Drive.
       * Returns { ok: true, fileName } on success, { ok: false, error } on failure.
       */
      performDriveBackup: async () => {
        const { driveBackup } = get();
        if (!driveBackup.enabled) return { ok: false, error: 'Drive no conectado' };

        const json = buildBackupJson(get());

        // La tarea de fondo ya no necesita que le dejemos nada preparado: se
        // arma el backup ella misma desde el estado que zustand persiste.

        // ponytail: `_withDriveToken` reintenta el callback ENTERO en un 401, así
        // que lo de dentro tiene que ser repetible. Hoy lo es —`pruneOldBackups`
        // se traga sus fallos y no propaga el 401— pero si algún día se añade
        // aquí algo no idempotente, hay que partir el callback en dos.
        try {
          const fileName = await get()._withDriveToken(async (token) => {
            const activeFolderId = driveBackup.folderId ?? (await findOrCreateFolder(token));
            const date     = new Date().toISOString().split('T')[0];
            const rawName  = driveBackup.backupName?.trim() || 'forma-backup';
            const safeName = rawName
              .toLowerCase()
              .replace(/[áàäâã]/g, 'a').replace(/[éèëê]/g, 'e')
              .replace(/[íìïî]/g, 'i').replace(/[óòöôõ]/g, 'o')
              .replace(/[úùüû]/g, 'u').replace(/ñ/g, 'n').replace(/ç/g, 'c')
              .replace(/[^a-z0-9\s-]/g, '')
              .replace(/\s+/g, '-')
              .replace(/-+/g, '-')
              .replace(/^-|-$/g, '') || 'forma-backup';
            const name = `${safeName}-${date}.fitdata`;
            await uploadBackup(token, activeFolderId, name, json);
            await pruneOldBackups(token, activeFolderId);
            const now = new Date().toISOString();
            set((s) => ({
              driveBackup: {
                ...s.driveBackup,
                lastBackup: now, lastBackupFile: name, folderId: activeFolderId,
              },
            }));
            await get()._syncDriveConfigToSecureStore();
            return name;
          });
          return { ok: true, fileName };
        } catch (e) {
          if (e?.message === 'Token expirado') return { ok: false, error: 'Token expirado' };
          return { ok: false, error: e?.message ?? 'Error desconocido' };
        }
      },

      // ══════════════════════════════════════════════════════════════════════
      // TRAINER SYNC (Supabase)
      // ══════════════════════════════════════════════════════════════════════

      /** El nombre que ven los clientes: aquí, y en todos sus huecos. */
      setTrainerName: (name) => {
        const trimmed = name?.trim() || null;
        set((state) => ({
          trainerSync: { ...state.trainerSync, trainerName: trimmed },
        }));
        const { trainerSync } = get();
        if (!trainerSync.userId) return;
        // También va sellado en cada programa que se manda: si esto falla, el
        // siguiente envío lo lleva igual.
        _ensureTrainerSession(trainerSync)
          .then(() => updateTrainerNameForSlots(trimmed))
          .catch((err) => console.warn('[setTrainerName]', err.message));
      },

      /** Resets sync mode (e.g. when switching modes). */
      resetTrainerSync: () =>
        set((state) => ({ trainerSync: { ...state.trainerSync, mode: null, code: null, userId: null, email: null } })),

      // ══════════════════════════════════════════════════════════════════════
      // CUENTA DE ENTRENADOR (M03-01 §5.1, C09 §3)
      // ══════════════════════════════════════════════════════════════════════
      //
      // La única puerta para entrar, cambiar o salir de la cuenta: Supabase,
      // traspaso de huecos, clientes y RevenueCat en un solo sitio. Fuera del
      // store nadie llama a `supabaseAuth` para esto (lo vigila
      // `src/accountBoundary.test.js`).
      //
      // Crear, cambiar de forma, «Ya tengo cuenta» y volver a entrar son lo
      // mismo: una CANDIDATA (la cuenta nueva, abierta en un cliente temporal)
      // que `_enterCandidate` instala. Funciona igual desde y hacia código,
      // Google o Apple.

      /**
       * Instala una cuenta candidata como la cuenta de entrenador del móvil, con
       * sus clientes. En este orden, y es lo que la hace a prueba de cortes:
       *
       *   1. La cuenta vieja OFRECE sus huecos a la nueva con su sesión, y la
       *      nueva los ACEPTA con la suya (E29: sin las dos, nada se mueve).
       *      Si falla, se lanza y no ha cambiado nada: el móvil sigue en la
       *      vieja, con su código.
       *   2. Se instala la sesión nueva.
       *   3. Solo entonces se apunta la cuenta nueva en `trainerSync`.
       *
       * Si la app muere entre 1 y 3, los huecos ya son de la nueva y el móvil
       * cree estar en la vieja: sus clientes salen «de otra cuenta» (no se
       * borra nada) y volver a entrar en la nueva lo deja todo en su sitio,
       * porque ofrecer y aceptar otra vez no mueve nada (la oferta se renueva
       * desde la vieja y aceptarla sobre huecos ya movidos da 0).
       */
      _enterCandidate: async (candidate, mode, { fullName, upgrade = false } = {}) => {
        const prev = get().trainerSync;
        let moved = false;   // los huecos (y con ellos la cola) pasan a la cuenta nueva

        // Solo MEJORAR la cuenta (código → Google/Apple, o entre ellos) traspasa (C10 §3.2). Entrar en
        // otra no: cada cliente se queda en la suya y aquí se lee `otherAccount` (N-09, N-19).
        if (upgrade && prev.userId && prev.userId !== candidate.userId) {
          // Nunca se juntan dos cuentas sin querer: antes de mover nada, la de destino tiene que estar vacía.
          // Los huecos que este móvil ya conoce no cuentan: pueden ser los de una mejora anterior que se cortó (R-D1).
          const own = new Set(Object.values(get().clients).map((c) => c.slotId).filter(Boolean));
          if (await candidateHasClients(candidate, own)) {
            const how = i18n.t(`account.short.${mode === 'apple' ? 'apple' : 'google'}`);
            throw Object.assign(new Error(i18n.t('account.errUpgradeTargetHasClients', { how })), { code: 'UPGRADE_TARGET_HAS_CLIENTS' });
          }
          let oldSession = true;
          try {
            await _ensureTrainerSession(prev);
          } catch (err) {
            // La cuenta vieja ya no existe (código borrado): no hay nada que ceder.
            if (err.code === 'TRAINER_CODE_NOT_FOUND') oldSession = false;
            // Sin sesión de Google/Apple no hay quien ceda. Sin clientes en la
            // nube tampoco hay nada que perder; con ellos, que entre antes.
            else if (err.code === 'TRAINER_LOGIN_NEEDED' && !hasCloudClients(get().clients, prev.userId)) oldSession = false;
            else throw err;
          }
          if (oldSession) {
            await offerTransfer('slots', candidate.userId);
            await acceptTransfer('slots', prev.userId, candidate.db);
            moved = true;
          }
        }

        await adoptTrainer(candidate);
        set((s) => ({
          trainerLoginNeeded: false,
          // Con traspaso los huecos y la cola van a la cuenta nueva (C10 §3.2); sin él, la cola era de la otra.
          ...(moved ? { clients: moveOwner(s.clients, prev.userId, candidate.userId) }
            : candidate.userId !== prev.userId ? { clients: _withoutQueue(s.clients) } : {}),
          trainerSync: {
            ...s.trainerSync,
            mode,
            code:   mode === 'code' ? candidate.code : null,
            userId: candidate.userId,
            email:  candidate.email ?? null,
          },
        }));
        _syncRetryTimer();

        // El nombre que ven los clientes sale de Apple o Google (la hoja de
        // entrada ya no lo pide); si el entrenador ya tenía uno, manda el suyo.
        const name = fullName || candidate.name;
        if (name && !get().trainerSync.trainerName) get().setTrainerName(name);

        await get().refreshTrainerSlots().catch((err) => console.warn('[TrainerAccount] refresco:', err.message));
        await get().syncPurchaserId(candidate.userId, { switched: candidate.userId !== prev.userId });
        return { userId: candidate.userId };
      },

      /**
       * Entrar con el id_token de Google o Apple. `fullName`: Apple, solo la primera vez.
       * `mustExist` («Ya tengo cuenta», M03-03 §7.4): si no hay cuenta de
       * entrenador rechaza con `{ notFound: true, createInstead }` sin haber
       * tocado NINGUNA sesión; `createInstead()` la crea con la misma candidata.
       */
      enterTrainerAccount: async ({ provider, idToken, accessToken, fullName, mustExist, upgrade = false }) => {
        const candidate = await trainerCandidateFromIdToken({ provider, idToken, accessToken });
        const enter = () => get()._enterCandidate(candidate, provider, { fullName, upgrade });
        if (mustExist && !candidate.existed) throw { notFound: true, createInstead: enter };
        return enter();
      },

      /** Crear una cuenta nueva con código personal. Solo la primera: de Google/Apple a código no se cambia (E49, R-D1). */
      createTrainerCodeAccount: async () => {
        if (get().trainerSync.userId) throw Object.assign(new Error(i18n.t('account.errAccountExists')), { code: 'ACCOUNT_EXISTS' });
        const candidate = await trainerCandidateNewCode();
        await get()._enterCandidate(candidate, 'code');
        return { code: candidate.code, userId: candidate.userId };
      },

      /**
       * Entrar con un código existente (reinstalar, «Ya tengo cuenta»). Con el
       * mismo código es el mismo usuario: `switched` sale falso y no restaura
       * compras (en iOS restaurar puede pedir la contraseña del Apple ID).
       */
      recoverTrainerAccount: async (code) => {
        const candidate = await trainerCandidateFromCode(code);
        return get()._enterCandidate(candidate, 'code');
      },

      /**
       * ¿Puede este móvil hablar con el servidor como el entrenador? Para Mi
       * cuenta: 'ok', 'login' (Google/Apple perdió la sesión: hay que volver a
       * entrar con el mismo) o 'unknown' (sin red, o sin cuenta).
       */
      trainerSessionState: async () => {
        const { trainerSync } = get();
        if (!trainerSync.userId) return 'unknown';
        try {
          await _ensureTrainerSession(trainerSync);
          return 'ok';
        } catch (err) {
          return err.code === 'TRAINER_LOGIN_NEEDED' ? 'login' : 'unknown';
        }
      },

      /**
       * Salir: el móvil deja la cuenta. Los clientes siguen en ella: volviendo a
       * la misma, vuelve todo; entrando en otra, salen «de otra cuenta». Solo
       * la sesión de entrenador: la de cliente no se toca. No sale de
       * RevenueCat: el PRO se queda (D9).
       */
      leaveTrainerAccount: async () => {
        if (get().trainerSync.userId) await signOutTrainer().catch(() => {});
        set((s) => ({ trainerLoginNeeded: false, _proPending: null, clients: _withoutQueue(s.clients), trainerSync: { ...s.trainerSync, mode: 'offline', code: null, userId: null, email: null } }));
        _syncRetryTimer();
      },

      /**
       * Invitar / «Pasar a la app» (C10 §3.3): si la ficha es `local`, primero se sube
       * (solo esa); luego se le da código y se le envía el programa de entrada (N-06).
       * Necesita red (N-03). Devuelve false si no se hizo (límite del plan gratis, doble
       * pulsación, o el cliente ya entró por otro lado).
       * Una ficha `otherAccount` no se puede invitar (N-19): `OTHER_ACCOUNT`.
       */
      connectClientToCloud: async (clientId) => {
        const { clients, trainerSync } = get();
        const client = clients[clientId];
        if (!client) throw new Error('Cliente no encontrado.');
        const link = linkOf(client, trainerSync.userId);
        if (isWithApp(link)) throw new Error('Este cliente ya está conectado a la nube.');
        if (!trainerSync.userId) throw new Error('Primero configura el modo de sincronización.');
        if (link === 'otherAccount') throw Object.assign(new Error(i18n.t('clients.otherAccountError')), { code: 'OTHER_ACCOUNT' });
        if (get().ui.linking?.[clientId]) return false;   // doble pulsación: ya hay una conexión en vuelo
        if (!get().profile.isPro) {
          const reason = connectReason(_planClients(get()), get().profile.freeClientIds, clientId);
          if (reason) { get()._paywall(reason, clientId); return false; }
        }
        // E42: sin ningún await entre la comprobación y la marca.
        set((s) => ({ ui: { ...s.ui, linking: { ...s.ui.linking, [clientId]: true } } }));

        try {
          return await get()._inviteClient(clientId);
        } finally {
          set((s) => _clearLinking(s, clientId));
        }
      },

      /**
       * Lo que hay detrás de invitar, con la plaza ya reservada por quien llama
       * (`connectClientToCloud` o `createClient`): sube la ficha si es `local`, le da
       * código y le envía su programa. Si el envío falla no se deshace nada: el código
       * ya vale y el programa queda en la cola (N-06).
       */
      _inviteClient: async (clientId) => {
        // La sesión puede haber caducado al reiniciar la app.
        await _ensureTrainerSession(get().trainerSync);

        // `force`: también lo apuntado de un `none` (le llega al cliente cuando canjee, R-C6).
        if (!(await get()._uploadClient(clientId, { force: true }))) {
          // El cliente ya está dentro (otro móvil lo invitó): no se le reemite el código.
          await get().refreshTrainerSlots().catch((err) => console.warn('[inviteClient] refresco:', err.message));
          return false;
        }
        const { slotId, code: existing } = get().clients[clientId] ?? {};
        if (!slotId) return false;   // lo borraron mientras tanto
        // Un hueco que ya traía código (el alta de una versión de antes, cuya respuesta se perdió) conserva el suyo: nadie lo ha visto.
        const code = existing ?? await reissueClientCodeRpc(slotId).catch((err) => { throw get()._slotError(clientId, err); });
        set((s) => patchClient(s, clientId, { ...codeGiven(code), programUploadedSig: null }));

        // Lo de después es de lo que ya tiene código: si falla, la cola lo reintenta.
        const programId = get().clients[clientId]?.activeProgramId;
        if (programId) {
          try {
            await get()._send(clientId, 'program', programId);
          } catch (err) {
            console.warn('[inviteClient] programa:', err?.message);
          }
        }
        return true;
      },

      /** «Pasar a la app» (C28 §4.0.5): es invitar. Desde aquí es invitado: EMPEZAR desaparece de su ficha. */
      moveClientToApp: (clientId) => get().connectClientToCloud(clientId),

      /**
       * «Cancelar invitación» (C10 §3.3): el código deja de valer y el cliente vuelve a
       * «sin app» (`none`). El hueco, su historial y todo lo demás se quedan. Si el
       * cliente acaba de entrar, no cambia nada y se refresca.
       */
      cancelClientInvitation: async (clientId) => {
        const client = get().clients[clientId];
        if (!client?.slotId || client.seated || !isWithApp(linkOf(client, get().trainerSync.userId))) return;
        await _ensureTrainerSession(get().trainerSync);
        try {
          await clearClientCode(client.slotId);
        } catch (err) {
          if (err.code !== 'SLOT_OCCUPIED') throw get()._slotError(clientId, err);
          await get().refreshTrainerSlots().catch((e) => console.warn('[cancelClientInvitation] refresco:', e.message));
          return;
        }
        // Sin código no hay nada que enviar: se va lo enviado y lo pendiente de enviar.
        set((s) => patchClient(s, clientId, { ...CODE_CLEARED, programDirty: false, overridesDirty: false, programUploadedSig: null, sendPending: undefined }));
        _syncRetryTimer();
      },

      /**
       * Sube UNA ficha a la cuenta (C10 §5): si es `local`, le crea el hueco sin código
       * (idempotente por `local_id`, E35); y manda al hueco lo apuntado (historial,
       * ejercicios propios y progreso de etapa), en el formato de un cliente. Con
       * `force` lo manda aunque no haya entrenos apuntados, si hay programa (el progreso va igual).
       *
       * Los hechos de la ficha se escriben DESPUÉS de lo apuntado: si algo falla
       * antes, sigue `local` y el siguiente intento lo repite entero. Guarda contra
       * pisar al cliente: el servidor solo escribe con el asiento vacío; si ya entró
       * (`SLOT_OCCUPIED`) no se toca nada y devuelve false (el refresco lo ve).
       */
      _uploadClient: async (clientId, { force = false } = {}) => {
        const { trainerSync } = get();
        const client = get().clients[clientId];
        if (!client) return false;
        const local = linkOf(client, trainerSync.userId) === 'local';
        const slot = local
          ? await createClientSlot(client.name, clientId, false)
          : { slotId: client.slotId, clientCode: client.code };

        // Con `force` también lo apuntado de un `none` sin entrenos, si hay programa (el progreso va igual).
        if (!(await get()._pushTrainerLog(clientId, slot.slotId, { force }))) return false;
        if (local && !get().clients[clientId]) {
          // La borraron mientras subía: el hueco recién creado no puede quedarse huérfano ni resucitarla.
          await deleteClientSlot(slot.slotId).catch((err) => console.warn('[uploadClient] hueco huérfano:', err.message));
          return false;
        }
        // Si mientras tanto la ficha ya tiene hueco (otra subida, una invitación) o se cambió de cuenta, no se pisa.
        if (local) {
          set((s) => (s.trainerSync.userId !== trainerSync.userId ? {}
            // `savedSig` null: lo guardado era de otra cuenta (o de nada); en esta, el guardado lo sube de nuevo.
            : patchClient(s, clientId, (c) => (c.slotId ? {} : { ...slotFacts({ id: slot.slotId, client_code: slot.clientCode }, trainerSync.userId), savedSig: null }))));
        }
        return true;
      },

      /**
       * Manda al hueco lo apuntado del cliente (historial, ejercicios propios y progreso de
       * etapa), en el formato de un cliente; el servidor suma. Lo comparten la subida (§5) y
       * guardar (§6). Sin entrenos no hay nada que contar (un historial vacío solo haría decir
       * al cliente que «hay historial»), salvo con `force` y programa: el progreso va igual.
       * Devuelve false si el cliente ya está dentro (`SLOT_OCCUPIED`): no se toca nada.
       */
      _pushTrainerLog: async (clientId, slotId, { force = false } = {}) => {
        const { clientLogs, customExercises, programs, clients } = get();
        const entries = clientLogs[clientId] ?? [];
        const program = programs[clients[clientId]?.activeProgramId];
        if (!entries.length && !(force && program)) return true;
        const used = new Set(entries.flatMap((e) => (e.exercises ?? []).map((x) => x.exerciseId)));
        const custom = Object.fromEntries(Object.entries(customExercises ?? {}).filter(([id]) => used.has(id)));
        // El sello de activación es el del propio programa: así, al restaurar,
        // `mergeProgressOnImport` da por buena esta posición.
        const progress = program ? progressBlob(program, program.stageActivatedAt ?? null) : null;
        try {
          await uploadTrainerLog(slotId, entries, custom, progress);
        } catch (err) {
          if (err.code === 'SLOT_OCCUPIED') return false;
          throw get()._slotError(clientId, err);
        }
        // Son mis propios entrenos: no cuentan como «sin revisar».
        set((s) => (!s.clients[clientId] ? {} : {
          ...patchClient(s, clientId, { remoteSessionsCount: entries.length }),
          trainerSync: {
            ...s.trainerSync,
            lastSeenSessionsCount: { ...s.trainerSync.lastSeenSessionsCount, [clientId]: entries.length },
          },
        }));
        return true;
      },

      /**
       * Guarda en la cuenta (C10 §6, N-17): para cada ficha por guardar —firma distinta de la
       * última guardada, ver `_pendingSig`—, su ficha y sus programas en la fila privada del
       * hueco (`trainer_save_client`) y, si nadie está dentro, lo apuntado en el historial del
       * hueco. NUNCA escribe lo que lee el cliente (`program_json`, `overrides_json`): guardar
       * no es enviar (N-06). UNA DETRÁS DE OTRA y un solo recorrido a la vez.
       *
       * `savedSig` = la firma de lo que se subió, calculada ANTES de subir: si algo cambia
       * mientras viaja, sigue pendiente y se vuelve a guardar (E55). No hay cola: lo pendiente
       * sale de comparar firmas, y por eso sobrevive a cerrar la app y a salir y volver a la cuenta.
       * Sin red para y deja el resto; otro error se registra y sigue con la siguiente; SLOT_GONE
       * deja la ficha «de otra cuenta». Lo que quede pendiente se reintenta con la escala de la cola.
       * Nunca lanza. Devuelve `{ saved, failed }`.
       */
      saveClients: () => {
        if (_savingClients) return _savingClients;
        _savingClients = (async () => {
          const { trainerSync } = get();
          let saved = 0, failed = false;
          if (!trainerSync.userId || trainerSync.mode === 'offline' || get().ui.online === false) return { saved, failed };
          const todo = pendingSaveIds(get());
          if (!todo.length) { if (get().ui.saveFailed) set((s) => ({ ui: { ...s.ui, saveFailed: false } })); return { saved, failed }; }
          try {
            await _ensureTrainerSession(trainerSync);
          } catch (err) {
            console.warn('[saveClients] sin sesión:', err.message);
            set((s) => ({ ui: { ...s.ui, saveFailed: true } }));
            return { saved, failed: true };
          }
          for (const id of todo) {
            const st = get();
            if (st.trainerSync.userId !== trainerSync.userId) break;   // se cambió de cuenta
            const c = st.clients[id];
            const sig = _pendingSig(st, c);
            if (!sig) continue;   // ya se guardó, se borró, se congeló…
            const card = buildClientCard(st, id);
            const programs = buildClientPrograms(st, id);
            try {
              await saveClientPrivate(c.slotId, card, programs).catch((err) => { throw get()._slotError(id, err); });
              // Con alguien dentro, lo apuntado no se sube; si acaba de entrar, se deja (el refresco lo verá).
              if (!c.seated) await get()._pushTrainerLog(id, c.slotId);
              // No se rearma el suscriptor de abajo por este `set`: no cambia nada de lo que se guarda.
              _ownSaveWrite = true;
              try { set((s) => patchClient(s, id, (cur) => (cur.slotId === c.slotId ? { savedSig: sig } : {}))); } finally { _ownSaveWrite = false; }
              saved += 1;
            } catch (err) {
              failed = true;
              if (isNetworkError(err)) break;
              if (err.code === 'SLOT_GONE') continue;
              // ponytail: aquí se enchufa el registro para «Enviar informe» (N-16) cuando exista; hasta entonces, solo la consola.
              console.warn(`[saveClients] ${id} no guardado (${err.code ?? 'ERR'}):`, err.message);
            }
          }
          set((s) => (s.ui.saveFailed === failed ? {} : { ui: { ...s.ui, saveFailed: failed } }));
          return { saved, failed };
        })().finally(() => { _savingClients = null; _syncRetryTimer(); });
        return _savingClients;
      },

      /** Cuántas fichas tienen cambios por guardar en la cuenta (Mi cuenta, C10-05). */
      pendingSaveCount: () => pendingSaveIds(get()).length,

      /**
       * Sube a la cuenta las fichas `local` (C10 §5): el entrenador con cuenta tiene
       * todos sus clientes en ella. UNA DETRÁS DE OTRA, y un solo recorrido a la vez.
       * Idempotente: repetirlo no duplica nada. Si falla por red, para y deja el resto
       * `local`; por otra cosa, avisa en el registro y sigue con la siguiente (se
       * reintenta en el próximo refresco). No mira el plan gratis: no crea clientes,
       * los guarda. Nunca lanza. Progreso en `ui.uploadingClients`.
       * Devuelve `{ uploaded, left }`: subidas ahora y las que siguen `local`.
       */
      uploadLocalClients: () => {
        if (_uploadingLocal) return _uploadingLocal;
        _uploadingLocal = (async () => {
          const { trainerSync } = get();
          const pending = () => Object.values(get().clients).filter((c) => linkOf(c, trainerSync.userId) === 'local' && !get().ui.linking?.[c.id]);
          const todo = pending();
          let uploaded = 0;
          if (!trainerSync.userId || trainerSync.mode === 'offline' || get().ui.online === false || !todo.length) return { uploaded, left: todo.length };
          try {
            await _ensureTrainerSession(trainerSync);
          } catch (err) {
            console.warn('[uploadLocalClients] sin sesión:', err.message);
            return { uploaded, left: todo.length };
          }
          const total = todo.length;
          set((s) => ({ ui: { ...s.ui, uploadingClients: { done: 0, total } } }));
          try {
            for (const { id } of todo) {
              // Pudo borrarse, subirse o invitarse mientras tanto; o cambiarse de cuenta.
              const c = get().clients[id];
              if (get().trainerSync.userId !== trainerSync.userId) break;
              if (!c || linkOf(c, trainerSync.userId) !== 'local' || get().ui.linking?.[id]) continue;
              try {
                if (await get()._uploadClient(id)) uploaded += 1;
              } catch (err) {
                if (isNetworkError(err)) break;
                console.warn(`[uploadLocalClients] ${id} no subido (${err.code ?? 'ERR'}):`, err.message);
              }
              set((s) => ({ ui: { ...s.ui, uploadingClients: { done: (s.ui.uploadingClients?.done ?? 0) + 1, total } } }));
            }
          } finally {
            set((s) => ({ ui: { ...s.ui, uploadingClients: null } }));
          }
          return { uploaded, left: pending().length };
        })().finally(() => { _uploadingLocal = null; });
        return _uploadingLocal;
      },

      /** Una ficha «de otra cuenta» es de solo lectura (N-19): se ve y se borra, nada más. */
      _isReadOnlyClient: (clientId) => {
        const c = get().clients[clientId];
        return !!c && isReadOnly(linkOf(c, get().trainerSync.userId));
      },

      /** Cuántas fichas siguen `local` con la cuenta puesta: aún no están en ella (Mi cuenta, el aviso de Salir). */
      localClientCount: () => {
        const { clients, trainerSync } = get();
        return trainerSync.userId ? Object.values(clients).filter((c) => linkOf(c, trainerSync.userId) === 'local').length : 0;
      },

      /**
       * Un hueco que el servidor dice que ya no es de esta cuenta (SLOT_GONE):
       * el cliente pasa a «de otra cuenta» y deja de mandársele nada. Devuelve
       * el error para relanzarlo: quien llamaba tiene que enterarse.
       */
      _slotError: (clientId, err) => {
        if (err?.code === 'SLOT_GONE' && get().clients[clientId]) {
          set((s) => patchClient(s, clientId, SLOT_LOST));
          return Object.assign(new Error(i18n.t('clients.slotGoneError')), { code: 'SLOT_GONE' });
        }
        return err;
      },

      /** Sin conexión no se intenta: el cliente sigue marcado como pendiente (U15-01). */
      _assertOnline: () => {
        if (get().ui.online === false) throw Object.assign(new Error('Network request failed'), { code: 'NETWORK' });
      },

      /** Lanza si al cliente no se le puede mandar nada desde esta cuenta. */
      _assertCloudClient: (clientId) => {
        const client = get().clients[clientId];
        if (!client?.slotId) throw new Error('Este cliente no tiene slot en Supabase.');
        const link = linkOf(client, get().trainerSync.userId);
        if (link === 'otherAccount') throw Object.assign(new Error(i18n.t('clients.slotGoneError')), { code: 'SLOT_GONE' });
        if (!canSend(link)) throw new Error('Este cliente no tiene slot en Supabase.');
        return client;
      },

      /**
       * «Enviar todo» (acción del usuario): sube lo que cada ficha tiene «sin
       * enviar», también a los invitados. Sin red no sale: cada envío falla por
       * red y queda en cola (N-06).
       */
      sendAll: async () => {
        const { trainerSync } = get();
        if (!trainerSync.mode || trainerSync.mode === 'offline') return { ok: 0, fail: 0 };
        let ok = 0, fail = 0;
        for (const c of Object.values(get().clients)) {
          if (clientLink(c, trainerSync) === 'none' || !(c.programDirty || c.overridesDirty) || get().isClientFrozen(c.id)) continue;
          try {
            if (c.programDirty && c.activeProgramId) await get().uploadProgramToClient(c.id, c.activeProgramId);
            if (c.overridesDirty) await get().sendOverrides(c.id);
            ok += 1;
          } catch (err) { fail += 1; console.warn('[sendAll]', c.id, err?.message); }
        }
        return { ok, fail };
      },

      /**
       * Reintenta la cola (N-06): solo fichas con `sendPending`, y manda lo de
       * ahora (el programa activo y las prescripciones de este momento). Si la
       * ficha ya no admite envíos, quita la marca. Una sola a la vez: la
       * segunda llamada recibe la que está en vuelo. Nunca lanza.
       */
      retrySendQueue: () => {
        if (_sendingPending) return _sendingPending;
        _sendingPending = (async () => {
          let ok = 0, fail = 0;
          const { trainerSync, ui } = get();
          if (ui.online === false || !trainerSync.mode || trainerSync.mode === 'offline') return { ok, fail };
          for (const { id } of Object.values(get().clients)) {
            for (const kind of ['program', 'overrides']) {
              const c = get().clients[id];
              if (!c?.sendPending?.[kind]) continue;
              if (clientLink(c, get().trainerSync) === 'none' || get().isClientFrozen(id) || (kind === 'program' && !c.activeProgramId)) {
                _setQueued(id, kind, false);
                continue;
              }
              try {
                await get()._send(id, kind, c.activeProgramId);
                ok += 1;
              } catch (err) { fail += 1; console.warn('[retrySendQueue]', id, err?.message); }
            }
          }
          return { ok, fail };
        })().finally(() => { _sendingPending = null; _syncRetryTimer(); });
        return _sendingPending;
      },

      /**
       * El ÚNICO sitio que sube programa o prescripciones a un hueco (N-06).
       * `kind`: 'program' | 'overrides'. Serializado por cliente (E84). Si
       * acaba bien quita la marca de cola; si falla por red la pone y arma el
       * reintento; si falla por otra cosa la quita. Relanza el error.
       */
      _send: (clientId, kind, programId) => {
        const run = async () => {
          try {
            get()._assertNotFrozen(clientId);
            const { trainerSync } = get();
            const client = get()._assertCloudClient(clientId);
            get()._assertOnline();
            await _ensureTrainerSession(trainerSync);

            if (kind === 'program') {
              const payload = get()._buildProgramJson(programId, false);
              if (!payload) throw new Error('Programa no encontrado.');
              const programData = JSON.parse(payload.json);
              // Firma ANTES de sellar trainerName: el sello no es un cambio del programa.
              const uploadedSig = programSignature(programData);
              const trainerName = get().trainerSync.trainerName;
              if (trainerName?.trim()) {
                // Stamp trainerName into every session template so clients see attribution
                [...Object.values(programData.sessionTemplates ?? {}), ...Object.values(programData.freeSessions ?? {})]
                  .forEach((tpl) => { tpl.trainerName = trainerName.trim(); });
              }
              await uploadProgram(client.slotId, programData, trainerName?.trim() || null)
                .catch((err) => { throw get()._slotError(clientId, err); });
              // Solo se limpia el aviso si el programa no cambió mientras viajaba la subida (E55).
              const nowJson = get()._buildProgramJson(programId, false)?.json;
              const unchanged = !!nowJson && programSignature(JSON.parse(nowJson)) === uploadedSig;
              set((s) => patchClient(s, clientId, {
                ...(unchanged ? { programDirty: false } : {}),
                programUploadedAt:  new Date().toISOString(),
                programUploadedSig: uploadedSig,
              }));
            } else {
              // Re-sella createdAt a «ahora» solo lo que cambió desde el último envío: la base
              // para consumirla es el momento del envío (una sesión hecha antes no la consume),
              // y lo ya enviado y hecho no revive (P24-01).
              const now = new Date().toISOString();
              const stamped = stampForSend(client.nextOverrides, now);
              await uploadOverrides(client.slotId, stamped).catch((err) => { throw get()._slotError(clientId, err); });
              // Si se editó mientras viajaba el envío, no se toca lo editado ni su marca (E55).
              set((s) => patchClient(s, clientId, (c) => ({
                overridesSentAt: now,
                ...(c.nextOverrides === client.nextOverrides ? { nextOverrides: stamped, overridesDirty: false } : {}),
              })));
            }
            _setQueued(clientId, kind, false);
          } catch (err) {
            // Red o sesión caducada: se podrá más tarde, sigue en cola. Lo demás no.
            _setQueued(clientId, kind, isNetworkError(err) || err?.code === 'TRAINER_LOGIN_NEEDED');
            throw err;
          } finally {
            _syncRetryTimer();
          }
        };
        // Sin envío previo arranca ya (lo que se sube es lo que había al llamar); con uno, espera su turno.
        const job = _sendChain[clientId] ? _sendChain[clientId].then(run, run) : run();
        _sendChain[clientId] = job;
        const clean = () => { if (_sendChain[clientId] === job) delete _sendChain[clientId]; };
        job.then(clean, clean);
        return job;
      },

      uploadProgramToClient: (clientId, programId) => get()._send(clientId, 'program', programId),

      // ── Next-session overrides (trainer side) ──────────────────────────────
      // A one-off prescription for the NEXT occurrence of a client's session.
      // Stored on the client; delivered to the client and consumed there later.
      // `entry` = { rows, replaceWith, note }, solo lo cambiado (P24-06 §10): un campo
      // vacío (null, '', sin filas con algo) se quita. Escribe en la cabeza de la cola.
      setOverrideTarget: (clientId, templateId, exerciseId, entry) => {
        if (get()._isReadOnlyClient(clientId)) return;
        if (get().isClientFrozen(clientId)) return get()._paywall('frozen', clientId);
        set((s) => {
          const client = s.clients[clientId];
          if (!client) return {};
          const overrides = { ...(migrateOverrides(client.nextOverrides) ?? {}) };
          const now = new Date().toISOString();
          const ov = overrides[templateId] ?? { templateId, queue: [{ id: generateId('ovr'), createdAt: now, updatedAt: now, exercises: {} }] };
          const [head, ...tail] = ov.queue;
          const exMap = { ...(head.exercises ?? {}) };
          const merged = { ...(exMap[exerciseId] ?? {}), ...entry };
          if (merged.rows) {
            merged.rows = merged.rows.map((r) => Object.fromEntries(Object.entries(r ?? {}).filter(([, v]) => v != null && v !== '')));
            if (!merged.rows.some((r) => Object.keys(r).length)) delete merged.rows;
          }
          Object.keys(merged).forEach((k) => {
            if (merged[k] == null || merged[k] === '') delete merged[k];
          });
          if (Object.keys(merged).length === 0) delete exMap[exerciseId];
          else exMap[exerciseId] = merged;

          if (Object.keys(exMap).length === 0 && tail.length === 0) delete overrides[templateId];
          else overrides[templateId] = { ...ov, queue: [{ ...head, exercises: exMap, updatedAt: now }, ...tail] };

          // overridesDirty mirrors programDirty: unsent changes to deliver.
          return { clients: { ...s.clients, [clientId]: { ...client, nextOverrides: overrides, overridesDirty: true } } };
        });
      },

      // Quita la cabeza de la cola (la plantilla, si no hay más).
      clearOverride: (clientId, templateId) => {
        if (get()._isReadOnlyClient(clientId)) return;
        if (get().isClientFrozen(clientId)) return get()._paywall('frozen', clientId);
        set((s) => {
          const client = s.clients[clientId];
          if (!client) return {};
          return {
            clients: {
              ...s.clients,
              [clientId]: { ...client, nextOverrides: consumeOverride(client.nextOverrides, templateId), overridesDirty: true },
            },
          };
        });
      },

      /** Envía las prescripciones de «próxima sesión» del cliente a su hueco (ver `_send`). */
      sendOverrides: (clientId) => get()._send(clientId, 'overrides'),

      /**
       * Downloads and merges a client's workout history from Supabase.
       * Uses the existing mergeWorkoutLog logic to avoid duplicates.
       */
      downloadClientHistory: async (clientId) => {
        get()._assertNotFrozen(clientId);
        const { trainerSync } = get();
        const client = get()._assertCloudClient(clientId);
        await _ensureTrainerSession(trainerSync);

        try {
          const downloaded = await downloadHistory(client.slotId).catch((err) => { throw get()._slotError(clientId, err); });
          // Un cliente con la versión vieja sube los ids de antes de juntar los
          // ejercicios repetidos (P09-exercise-variants.md §3.3).
          const incoming = { workoutLog: downloaded.history ?? [], customExercises: downloaded.customExercises };
          migrateExerciseRefs(incoming, get().getEffectiveLibrary());
          const { progress, updatedAt } = downloaded;
          const history      = downloaded.history ? incoming.workoutLog : downloaded.history;
          const clientCustom = incoming.customExercises;
          // Mirror the client's counters verbatim — never recompute them here
          // (spec §3.1). Kept even when there is no new history to merge.
          // The session count comes fresh with them: it is the same number the
          // server keeps in `sessions_count` (both written by `uploadHistory`
          // from one list), and `markHistoryViewed` must not mark a stale one
          // as seen (C04-qa-sep-conexion.md §4).
          set((s) => patchClient(s, clientId, {
            remoteSessionsCount: history?.length ?? 0,
            ...(progress ? { progress } : {}),
          }));
          if (!history?.length && !Object.keys(clientCustom ?? {}).length) {
            return { merged: 0 };
          }

          // Import any custom exercise definitions the client sent (so trainer can resolve names)
          if (clientCustom && Object.keys(clientCustom).length > 0) {
            set((s) => ({
              // Solo los que faltan: los que le asigné vuelven con su mismo id,
              // y su copia (quizá tocada en su móvil) no pisa la mía, que es la
              // que usan mis programas y los de los demás clientes.
              customExercises: { ...clientCustom, ...s.customExercises },
            }));
          }

          // Merge into this client's separated log — never into the trainer's own
          // workoutLog. Append-only by id: entries absent from the upload (client
          // deleted them, or reinstalled) are kept — this is the trainer's record.
          // A changed copy of a known entry (RPE added in the recap) replaces it.
          const existing  = get().clientLogs[clientId] ?? [];
          const merged    = mergeClientLog(existing, history, { update: true, deleted: get().deletedClientLogIds, programs: get().programs });
          const newCount  = merged.length - existing.length;

          set((s) => (!s.clients[clientId] ? {} : {
            clientLogs: { ...s.clientLogs, [clientId]: merged },
            ...patchClient(s, clientId, (c) => {
              // Lo preparado que el cliente ya hizo se va (ya lo consumió: no hace falta reenviar).
              const left = dropConsumed(c.nextOverrides, merged);
              return {
                lastHistorySync: updatedAt,
                syncErrorAt:     null,
                ...(newCount > 0 ? { historyHasNew: true } : {}),
                ...(left !== c.nextOverrides ? { nextOverrides: left } : {}),
              };
            }),
          }));

          return { merged: newCount };
        } catch (err) {
          // Record error timestamp so ClientCard can show a visual indicator
          set((s) => patchClient(s, clientId, { syncErrorAt: new Date().toISOString() }));
          throw err;
        }
      },

      /** Marks client history as viewed — clears badge and records current remote count as seen. */
      markHistoryViewed: (clientId) => {
        const remoteCount = get().clients[clientId]?.remoteSessionsCount ?? 0;
        set((s) => (!s.clients[clientId] ? {} : {
          ...patchClient(s, clientId, { historyHasNew: false }),
          trainerSync: {
            ...s.trainerSync,
            lastSeenSessionsCount: {
              ...s.trainerSync.lastSeenSessionsCount,
              [clientId]: remoteCount,
            },
          },
        }));
      },

      /**
       * Pone la lista de clientes al día con los huecos del servidor (C09 §3.3).
       * El servidor manda; aquí se refleja:
       *
       *  - Hueco que falta en local (reinstalar, otro móvil) → ficha nueva, con
       *    el programa que hay en el hueco. TODOS: también el invitado, el
       *    reemitido y el que se fue, que siguen siendo clientes de esta cuenta.
       *  - Hueco conocido → contadores, «¿ha entrado?», «¿se fue?» y su código
       *    (pudo reemitirse desde otro móvil).
       *  - Cliente cuyo hueco ya no está en esta cuenta pero existe en otra →
       *    «de otra cuenta» (`SLOT_LOST`): no se le manda nada, y si se vuelve
       *    a la cuenta buena se recupera solo. Borrarlo sería perder clientes
       *    por un error de cuenta.
       *  - Cliente cuyo hueco borró ESTA cuenta desde otro móvil (R-B6) → se
       *    borra aquí también; si lo borró un móvil de antes de C10 para cancelar su
       *    invitación, queda `local` y la siguiente subida le crea otro hueco.
       *  - Antes de todo, las fichas `local` suben a la cuenta (`uploadLocalClients`).
       *    Si no se puede preguntar, se queda «de otra cuenta».
       *  - Huecos de clientes borrados aquí → se borran allí (`_flushDeletedSlots`).
       *
       * Ligero: del historial solo lee `progress`, nunca las entradas.
       */
      refreshTrainerSlots: async () => {
        const { trainerSync } = get();
        if (!trainerSync.userId) return;

        // Guard de reentrada por cuenta: el efecto de montaje y el
        // pull-to-refresh no se coordinan. El segundo de la MISMA cuenta se
        // descarta (el refresco es idempotente); uno de otra cuenta no, que es
        // justo el de después de cambiar.
        // ponytail: un flag, no una cola.
        if (get()._refreshingSlots === trainerSync.userId) return;
        set({ _refreshingSlots: trainerSync.userId });

        try {
          await _ensureTrainerSession(trainerSync);
          await get()._flushDeletedSlots();
          // Las fichas `local` suben primero (C10 §5): así salen en la lista de huecos de abajo.
          // Nunca lanza; lo que falle se reintenta en el siguiente refresco.
          await get().uploadLocalClients();

          // Qué huecos creía tener ANTES de preguntar: un cliente creado
          // mientras tanto no está en la respuesta y no es «de otra cuenta».
          const askedFor = new Set(Object.values(get().clients).map((c) => c.slotId).filter(Boolean));
          const slots = await getTrainerSlots();
          const recovered = [];

          const inSlots = new Set(slots.map((slot) => slot.id));
          const missing = [...askedFor].filter((id) => !inSlots.has(id));
          let gone = new Map();   // hueco → 'deleted' | 'cancelled', los que ESTA cuenta borró
          if (missing.length) {
            try {
              gone = new Map((await deletedSlots(missing)).map((r) => [r.slot_id, r.kind]));
            } catch (err) {
              console.warn('[refreshTrainerSlots] huecos ausentes sin comprobar:', err.message);
            }
          }

          // Un solo `set`, y `clients` leído DENTRO del updater: dos refrescos
          // solapados no pueden crear dos fichas para el mismo hueco.
          set((s) => {
            // Mientras se preguntaba se cambió de cuenta: esta respuesta es de la vieja.
            if (s.trainerSync.userId !== trainerSync.userId) return {};
            const next = { ...s.clients };
            // Con foto (C10-07) el borrado aún se puede deshacer: ni su hueco ni su id se recuperan.
            const deleted = new Set([...(s.trainerSync.deletedSlotIds ?? []), ...[..._undoableDeletes.values()].map((d) => d.client.slotId).filter(Boolean)]);
            const bySlot = new Map(slots.map((slot) => [slot.id, slot]));
            const known = new Set(Object.values(next).map((c) => c.slotId).filter(Boolean));
            // ponytail: con un alta en vuelo (`ui.linking`) el hueco que aún no
            // conocemos puede ser el suyo; recrearlo duplicaría la ficha (E42).
            // Si era de verdad uno nuevo, se recupera en el siguiente refresco.
            const creating = Object.values(s.ui.linking ?? {}).some(Boolean);

            for (const slot of slots) {
              if (creating || known.has(slot.id) || deleted.has(slot.id) || _undoableDeletes.has(slot.local_id)) continue;
              // El hueco nombra a una ficha de este móvil (N-08): el alta llegó pero su
              // respuesta no (E63), o es una ficha `local` / de otra cuenta que ya existía.
              const own = slot.local_id && next[slot.local_id];
              if (own && !canSave(linkOf(own, trainerSync.userId))) {
                // Con su programa por subir, que el invitado lo mande solo (sin código no hay a quién).
                next[own.id] = { ...own, ...slotFacts(slot, trainerSync.userId), savedSig: null, programDirty: !!own.activeProgramId && !!slot.client_code };
                known.add(slot.id);
                continue;
              }
              // Esa ficha ya tiene otro hueco de esta cuenta: nunca dos fichas con un id (C10-03).
              if (own) continue;
              // El id de la ficha vive en el hueco (N-20); solo uno sin él (datos viejos) estrena id.
              const id = slot.local_id ?? generateId('client');
              next[id] = {
                id,
                name:         slot.client_name ?? 'Cliente',
                createdAt:    new Date().toISOString().split('T')[0],
                activeProgramId: null,
                fullName: '', phone: '', email: '', notes: '',
                bodyWeight: [], billing: [], status: 'active',
                ...slotFacts(slot, trainerSync.userId),
                // Aún sin su programa: si la bajada falla, el próximo refresco lo reintenta (E39).
                programMissing: true,
                color:       nextIdentityColor(Object.values(next)),
              };
              known.add(slot.id);
              recovered.push(id);
            }

            for (const clientId of Object.keys(next)) {
              const c = next[clientId];
              const slot = bySlot.get(c.slotId);
              if (!slot) {
                if (!askedFor.has(c.slotId)) continue;
                if (gone.get(c.slotId) === 'cancelled') next[clientId] = { ...c, ...UNINVITED };
                // Solo si el hueco era de esta cuenta: el de otra no lo toca este refresco.
                else if (!gone.has(c.slotId) && c.slotOwner === trainerSync.userId) next[clientId] = { ...c, ...SLOT_LOST };
                continue;
              }
              next[clientId] = {
                ...c,
                // `client_id` es la única señal real de que ha entrado: tener
                // hueco solo significa que TÚ lo creaste. Si se fue él, el
                // código sigue valiendo para volver.
                ...slotFacts(slot, trainerSync.userId),
                remoteSessionsCount: slot.sessions_count ?? 0,
                // La etapa que pinta la lista sigue al cliente sin abrir su
                // ficha (C04-qa-sep-conexion.md §3.2 e). Espejo, nunca recálculo.
                // A un congelado solo se le actualiza el contador (E43, R-E2).
                progress:            get().isClientFrozen(clientId) ? c.progress : (slot.progress ?? c.progress),
              };
            }

            return { clients: next };
          });

          // Ids que faltan o no cuadran (C10-03, §4.2): gana el id de la ficha (N-20).
          // Idempotente: lo que falle (red, DUPLICATE_CLIENT) se reintenta en el siguiente refresco.
          if (get().trainerSync.userId === trainerSync.userId) {
            const bySlot = new Map(slots.map((slot) => [slot.id, slot]));
            for (const c of Object.values(get().clients)) {
              const slot = c.slotOwner === trainerSync.userId ? bySlot.get(c.slotId) : null;
              if (!slot || slot.local_id === c.id) continue;
              try {
                await setSlotLocalId(slot.id, c.id);
              } catch (err) {
                console.warn(`[refreshTrainerSlots] id de ${c.id} no fijado (${err.code ?? 'ERR'}):`, err.message);
              }
            }
          }

          if (gone.size && get().trainerSync.userId === trainerSync.userId) {
            for (const c of Object.values(get().clients)) if (gone.get(c.slotId) === 'deleted') get().deleteClient(c.id, { slotGone: true });
          }

          // Los de refrescos anteriores que se quedaron sin recuperar (bajada fallida).
          // `programMissing` solo la ponen las fichas recuperadas: "sin programa" a secas
          // no distingue de un programa que el entrenador quitó a propósito. Una que ya
          // tiene programa también vuelve a intentarse: su ficha aún no ha bajado, y
          // guardarla así pisaría en el servidor la buena (C10-05).
          const retry = [];
          for (const c of Object.values(get().clients)) {
            if (!c.programMissing || recovered.includes(c.id)) continue;
            if (canSave(linkOf(c, trainerSync.userId))) retry.push(c.id);
            else if (c.activeProgramId) set((s) => patchClient(s, c.id, { programMissing: undefined }));
          }
          // Sus filas privadas (ficha y programas), en UNA consulta (§8.2). Si falla, ninguna se
          // da por recuperada: sin la fila no se sabe si hay ficha que bajar, y el siguiente refresco lo reintenta (E39).
          const toRecover = [...recovered, ...retry];
          let rows = new Map();
          if (toRecover.length) {
            try {
              const slotIds = toRecover.map((id) => get().clients[id]?.slotId).filter(Boolean);
              rows = new Map((await getClientPrivates(slotIds)).map((r) => [r.slot_id, r]));
            } catch (err) {
              console.warn('[refreshTrainerSlots] fichas guardadas sin bajar:', err.message);
              rows = null;
            }
          }
          if (rows) for (const clientId of toRecover) await get()._recoverSlotProgram(clientId, rows.get(get().clients[clientId]?.slotId) ?? null);

          // Lo que quede por guardar en la cuenta (C10-05). Nunca lanza.
          if (get().trainerSync.userId === trainerSync.userId) await get().saveClients();
        } finally {
          set({ _refreshingSlots: null });
        }
      },

      /**
       * Al recuperar un cliente del servidor (C10 §8.2), vuelve con lo suyo. Quita
       * `programMissing` al terminar bien; si algo falla se queda y el siguiente refresco lo
       * reintenta (E39). Con el cliente congelado SÍ recupera: bajarlo es devolverle al
       * entrenador lo que ya era suyo, no recibir del cliente (R-E3).
       *
       * `row`: su fila privada (`trainer_client_private`) o null si el hueco nunca se guardó.
       *  - Con fila: la ficha sale de `card_json` (sus etiquetas se suman al registro), sus
       *    programas de `programs_json` con sus ids, y su historial del hueco. `savedSig` = la
       *    firma de lo bajado, así que no se vuelve a subir. Un programa activo que el
       *    entrenador le asignó mientras tanto no se pisa.
       *  - Sin fila: como siempre, el programa del hueco, que es el último que se le mandó.
       *
       * En los dos casos se marca el programa como ya enviado, para que no salga «Cambios sin
       * enviar» de algo que es idéntico.
       */
      _recoverSlotProgram: async (clientId, row = null) => {
        const client = get().clients[clientId];
        if (!client?.slotId) return;
        try {
          if (row) return await get()._recoverFromPrivate(clientId, row);
          const file = await downloadSlotProgram(client.slotId);
          // Mientras bajaba, el entrenador le asignó otro: ese manda, no se pisa.
          const assigned = !!get().clients[clientId]?.activeProgramId;
          if (file?.program && !assigned) get().importForClient(clientId, file, 'replace', { restore: true });
          // Sin programa en el hueco no hay nada que reintentar: se limpia también.
          set((s) => patchClient(s, clientId, { programMissing: undefined }));
          if (!file?.program || assigned) return;
          get()._markProgramSent(clientId);
        } catch (err) {
          console.warn('[refreshTrainerSlots] programa no recuperado:', err.message);
        }
      },

      /** El programa activo del cliente cuenta como enviado: es el que hay en su hueco. */
      _markProgramSent: (clientId) => {
        const programId = get().clients[clientId]?.activeProgramId;
        const built = programId && get()._buildProgramJson(programId, false);
        if (built) {
          set((s) => patchClient(s, clientId, {
            programDirty: false, programUploadedSig: programSignature(JSON.parse(built.json)),
          }));
        }
      },

      /** La mitad de `_recoverSlotProgram` con fila privada. Lanza si algo falla. */
      _recoverFromPrivate: async (clientId, row) => {
        // Antes de tocar nada: si el historial no baja, no se da por recuperada.
        const dl = await downloadHistory(get().clients[clientId].slotId);
        const incoming = { workoutLog: dl.history ?? [], customExercises: dl.customExercises };
        migrateExerciseRefs(incoming, get().getEffectiveLibrary());
        let assigned = false;
        set((s) => {
          const cur = s.clients[clientId];
          if (!cur) return {};   // la borraron mientras bajaba
          assigned = !!cur.activeProgramId;
          const card = applyClientCard(s, clientId, row.card_json);
          const progs = applyClientPrograms(s, row.programs_json);
          const next = {
            ...s, ...progs,
            tagRegistry: card.tagRegistry,
            goalRegistry: card.goalRegistry,
            metrics: card.metrics,
            customExercises: { ...(incoming.customExercises ?? {}), ...progs.customExercises },   // lo del cliente solo rellena huecos
            clientLogs: { ...s.clientLogs, [clientId]: mergeClientLog(s.clientLogs[clientId], incoming.workoutLog, { update: true, deleted: s.deletedClientLogIds, programs: progs.programs ?? s.programs }) },
            // El programa que se le asignó aquí mientras tanto manda sobre el de la ficha guardada.
            clients: { ...s.clients, [clientId]: { ...card.client, ...(assigned ? { activeProgramId: cur.activeProgramId } : {}), programMissing: undefined } },
          };
          next.clients[clientId].savedSig = saveSig(next, clientId);
          return { tagRegistry: next.tagRegistry, goalRegistry: next.goalRegistry, metrics: next.metrics, programs: next.programs, sessionTemplates: next.sessionTemplates, customExercises: next.customExercises, clientLogs: next.clientLogs, clients: next.clients };
        });
        if (assigned) return;
        // «Cambios sin enviar» como estaba en el móvil perdido (N-06; la marca viene en la ficha). Con
        // cambios, sin firma de lo enviado: sigue pendiente hasta enviarlo. Sin ellos, lo activo es lo enviado.
        if (row.card_json?.programDirty) set((s) => patchClient(s, clientId, { programUploadedSig: null }));
        else get()._markProgramSent(clientId);
      },

      /**
       * Reemite el código de un cliente: código nuevo y asiento liberado, sin
       * tocar su historial. Es la salida de los tres casos que antes no tenían
       * ninguna (`docs/specs/C01-client-connection.md` §3.3, §3.4, §4.4):
       *
       *   · el cliente reinstaló siendo anónimo y su identidad se perdió;
       *   · perdió el código;
       *   · el código se filtró y hay que revocarlo.
       *
       * El cliente que estuviera dentro queda fuera, que es lo correcto en los
       * tres. Devuelve el código nuevo para poder enseñarlo al momento.
       */
      reissueClientCode: async (clientId) => {
        get()._assertNotFrozen(clientId);
        const { trainerSync } = get();
        const client = get()._assertCloudClient(clientId);

        await _ensureTrainerSession(trainerSync);
        const newCode = await reissueClientCodeRpc(client.slotId).catch((err) => { throw get()._slotError(clientId, err); });

        // El asiento queda vacío: hasta que el cliente entre con el código
        // nuevo, la ficha vuelve a enseñar la tarjeta del código.
        set((s) => patchClient(s, clientId, codeGiven(newCode)));

        return newCode;
      },

      /**
       * Consulta un código sin vincularse (paso 1: «Programa encontrado»).
       * Usa la identidad de cliente que ya hubiera: antes abría un anónimo
       * nuevo en cada consulta y el cliente perdía el asiento que ya tenía con
       * solo escribir un código y cancelar.
       */
      validateClientCode: async (code) => {
        const own = ownClientError(get().clients, code);
        if (own) throw own;
        await ensureClientSession();
        const slot = await getSlotByClientCode(code);
        if (!slot) throw Object.assign(new Error(i18n.t('trainer.errCodeNotFound')), { code: 'CODE_NOT_FOUND' });
        if (!slot.program_name) throw new Error(i18n.t('trainer.errNoProgramYet'));
        if (slot.locked_by) throw seatLockedError();
        return {
          programName:      slot.program_name,
          // Lo usa OTRO móvil: entrar lo desconecta (C09 §4.6). La hoja lo
          // avisa antes de pulsar. Ocupado por mí no cuenta.
          alreadyLinked:    !!slot.is_linked && !slot.is_mine,
          hasRemoteHistory: !!slot.has_history,
          trainerName:      slot.trainer_name ?? null,
        };
      },

      /**
       * Escribe el progreso en un programa (quitando los campos de ciclos que
       * arrastre). Si cambia la etapa o su inicio, el aviso de fin de etapa que
       * estuviera aplazado era de la anterior: se olvida.
       */
      _writeProgress: (programId, counters) => {
        const prog = get().programs[programId];
        if (!prog) return;
        const moved = counters.currentStageIndex !== prog.currentStageIndex
          || counters.stageStartedOn !== prog.stageStartedOn;
        set((s) => ({
          programs: { ...s.programs, [programId]: applyProgress(prog, counters) },
          ...(moved ? { stageBannerSnooze: withoutKey(s.stageBannerSnooze, programId) } : {}),
        }));
      },

      /**
       * Pulls the client's own slice back out of their slot after a (re)connect:
       * their stage progress ALWAYS, their workout log only if they
       * accepted the merge — progress is state, not a reading of the log, so a
       * client who declines the history still lands where they left off
       * (spec §6.4).
       *
       * Must run AFTER the program has been imported: the counters are written
       * onto that program, overriding whatever the trainer's copy carried.
       * Never throws — a failed restore still leaves the client with a program.
       */
      _restoreFromSlot: async (seat, programId, mergeHistory) => {
        try {
          const downloaded = seat;
          const incoming   = { workoutLog: downloaded.history ?? [], customExercises: downloaded.customExercises };
          migrateExerciseRefs(incoming, get().getEffectiveLibrary());   // P09-exercise-variants.md §3.3
          const { progress } = downloaded;
          const remoteEntries = incoming.workoutLog;
          const remoteCustom  = incoming.customExercises;

          // Same merge rule as a live program update: the blob wins UNLESS the
          // imported program carries an activation stamp newer than the one the
          // blob was computed under — then the trainer moved this client while
          // the blob sat in the slot, and the move wins.
          const prog = get().programs[programId];
          if (prog) {
            get()._writeProgress(programId, mergeProgressOnImport({
              blob:           progress,
              program:        prog,
              lastActivation: progress?.appliedActivation ?? null,
            }));
          }

          if (!mergeHistory) return;

          const localIds   = new Set((get().workoutLog ?? []).map((e) => e.id));
          const deleted    = get().deletedLogIds ?? {};
          const newEntries = (remoteEntries ?? []).filter((e) => e.id && !e.deletedAt && !deleted[e.id] && !localIds.has(e.id));
          if (newEntries.length > 0 || Object.keys(remoteCustom ?? {}).length > 0) {
            set((s) => ({
              workoutLog: [...s.workoutLog, ...newEntries].sort(
                (a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0),
              ),
              // Remote custom exercises fill gaps; local definitions take priority
              customExercises: { ...remoteCustom, ...s.customExercises },
            }));
          }
        } catch (err) {
          // Non-fatal — program still imported; history can be fetched manually later
          console.warn('[_restoreFromSlot]', err.message);
        }
      },

      /**
       * Conecta al cliente con el hueco del código e importa el programa.
       * Identidad de cliente → ocupar el asiento → descargar (en este orden: la
       * consulta por código no publica el programa) → importar.
       *
       * El servidor suelta el asiento que el cliente tuviera en otro hueco (un
       * cliente, un asiento): «cambiar de entrenador» deja al anterior viendo
       * que se fue, no un fantasma conectado para siempre.
       *
       * @param {string}  code               El código XXXX-XXXX.
       * @param {object}  [opts]
       * @param {boolean} [opts.mergeHistory] Fusionar el historial del hueco con el local.
       */
      linkToTrainer: async (code, { mergeHistory = false } = {}) => {
        const own = ownClientError(get().clients, code);
        if (own) throw own;
        await get()._flushRelease();
        const userId = await ensureClientSession();
        const slot = await getSlotByClientCode(code);
        if (!slot) throw Object.assign(new Error(i18n.t('trainer.errCodeNotFound')), { code: 'CODE_NOT_FOUND' });
        if (!slot.program_name) throw new Error(i18n.t('trainer.errNoProgramYet'));

        // El código entra aunque haya otro dentro, que sale (C09 §4.6) — salvo
        // que haya entrado con Google/Apple: a ese no lo echa un código (§4.7).
        if (slot.locked_by) throw seatLockedError();
        // Lo pendiente del asiento actual, antes de soltarlo. Si no sube, no bloquea: sigue en el log (E51).
        const { pendingUpload, uploadDue } = get().clientSync;
        if (pendingUpload || uploadDue) await get().uploadHistoryToTrainer();
        await linkClientToSlot(code).catch((err) => {
          throw err.code === 'SEAT_LOCKED' ? seatLockedError() : err;
        });
        await get()._adoptSeat({ code, userId, mergeHistory });
        get().showToast(i18n.t('trainer.connectedToast'));
      },

      /**
       * Ya ocupa un asiento: descarga su programa y se queda con él. Lo comparten
       * entrar con código y reconectar con Google/Apple en otro móvil.
       */
      _adoptSeat: async ({ code = null, userId, provider = null, mergeHistory }) => {
        // Si ya entraba con Google/Apple (se desconectó y mete el código de otro
        // entrenador), sigue entrando con esa cuenta: no hay que volver a vincular.
        provider = provider ?? await clientProvider().catch(() => null);
        const seat = await seatOf();
        if (!seat) throw Object.assign(new Error(i18n.t('trainer.lostTitle')), { code: 'NO_SEAT' });
        const { programJson } = seat;
        if (!programJson) throw new Error(i18n.t('trainer.errNoProgramYet'));
        // Por si el código no estaba en la ficha (se reemitió en otro móvil): el
        // programa del asiento es el de un cliente de este móvil. Se suelta el
        // asiento y no se importa nada.
        const local = get().programs[programJson.program?.id];
        if (local && local.owner !== 'me') {
          await releaseClientSlot(undefined, seat.slotId).catch(() => {});
          throw Object.assign(new Error(i18n.t('trainer.errOwnClient')), { code: 'OWN_CLIENT' });
        }

        // Para volver a él al desconectarse. Si ya estaba conectado (cambia de
        // entrenador), el de antes de todo, no el del entrenador anterior.
        const prev = get().clientSync;
        // Lo pendiente sigue pendiente solo si vuelve al mismo asiento (E51, E53).
        const carry = prev.slotId === seat.slotId && !!(prev.pendingUpload || prev.uploadDue);
        const previousActiveProgramId = prev.slotId ? prev.previousActiveProgramId : (get().profile.activeProgramId ?? null);

        get().importData(programJson, { program: true, log: false }, { silent: true });
        // El progreso siempre; el historial, si lo aceptó (spec §6.4).
        await get()._restoreFromSlot(seat, programJson?.program?.id, mergeHistory);

        set(() => ({
          // Las lápidas son del asiento en que se hicieron (E68).
          ...(prev.slotId === seat.slotId ? {} : { deletedLogIds: {} }),
          clientSync: {
            slotId:                 seat.slotId,
            clientCode:             code ? code.trim().toUpperCase() : null,
            supabaseUserId:         userId,
            googleLinked:           !!provider,
            linkedProvider:         provider,
            trainerName:            seat.trainerName,
            pendingUpload:          false,
            uploadDue:              carry,
            lastSyncedAt:           null,
            syncErrorAt:            null,
            lostAt:                 null,
            // La hora del SERVIDOR del programa importado, no la del móvil: se
            // compara con `program_updated_at`, y con el reloj del móvil
            // adelantado se ignoraban los cambios del entrenador (C09 §4.4).
            lastProgramImportedAt:  seat.updatedAt ?? new Date().toISOString(),
            // Base de «¿ha activado otra etapa el entrenador?» (spec §6.3)
            lastAppliedStageActivation: programJson?.program?.stageActivatedAt ?? null,
            previousActiveProgramId,
            trainerProgramIds:      [programJson?.program?.id].filter(Boolean),
            linkedAt:               new Date().toISOString(),
            pendingOverrides:       {},
            releaseDue:             null,   // entrar en un asiento suelta el anterior en el servidor
          },
        }));
        if (carry) await get().uploadHistoryToTrainer();
      },

      /**
       * El servidor contestó que este cliente ya no tiene asiento (lo borró,
       * le reemitió el código o borró su cuenta). Se dice en la pantalla de
       * Entrenador y se deja de subir. Un corte de red NO llega aquí.
       */
      _markClientLost: async () => {
        if (get().clientSync.lostAt) return;
        set((s) => ({ clientSync: { ...s.clientSync, lostAt: new Date().toISOString(), lostReason: 'gone', pendingUpload: false, pendingProgramUpdate: null } }));
        // Por qué, porque cambia qué hacer (C09 §4.6):
        //   'identity'  este móvil perdió su identidad → volver a entrar con su código
        //   'taken'     alguien entró con su código → si no fue él, código nuevo
        //   'gone'      lo desconectó su entrenador → pedirle un código
        // Sin respuesta se queda en lo general.
        const reason = !(await clientSessionUserId().catch(() => 'unknown')) ? 'identity'
          : await clientLostReason().catch(() => 'gone');
        set((s) => ({ clientSync: { ...s.clientSync, lostReason: reason } }));
      },

      /**
       * Checks whether the trainer has updated the program since the client last imported it.
       * If so, silently re-imports the new program_json.
       * Called on app startup so clients always get the latest program (e.g. new trainerName,
       * exercise changes, etc.) without having to disconnect and reconnect.
       */
      checkAndPullProgramUpdates: async () => {
        const { clientSync } = get();
        if (clientSync.releaseDue) await get()._flushRelease();
        if (!clientSync.slotId || clientSync.lostAt) return;

        try {
          const seat = await seatOf();
          // Respuesta del servidor, no fallo de red: ya no tiene asiento.
          if (!seat) { await get()._markClientLost(); return; }
          // Otro asiento: ha cambiado de entrenador (aquí o en otro móvil), no es una actualización (E53).
          if (seat.slotId !== clientSync.slotId) { await get()._adoptSeat({ userId: await clientSessionUserId() }); return; }
          // Corre al arrancar y al volver a primer plano: buen momento para
          // reintentar una subida que falló, sin esperar al botón del aviso.
          if (clientSync.pendingUpload || clientSync.uploadDue) get().uploadHistoryToTrainer().catch(() => {});
          const { programJson, updatedAt, trainerName, overrides } = seat;
          // Un entrenador con la versión vieja manda los ids de antes de juntar
          // los ejercicios repetidos (P09-exercise-variants.md §3.3). Antes del
          // diff, o el aviso contaría como cambio lo que solo es un id nuevo.
          migrateExerciseRefs(programJson, get().getEffectiveLibrary());
          migrateExerciseRefs({ clientSync: { pendingOverrides: overrides } }, get().getEffectiveLibrary());

          // Always sync trainer name if it changed (independent of program updates)
          if (trainerName !== undefined && trainerName !== clientSync.trainerName) {
            set((s) => ({
              clientSync: { ...s.clientSync, trainerName: trainerName ?? null },
            }));
          }

          // Pull next-session overrides, skipping any already consumed locally
          // (a session of that template logged at/after the override was sent).
          // Independent of program updates, so handled before the early return.
          const log = get().workoutLog;
          const fresh = dropConsumed(migrateOverrides(overrides), log, { requireSent: false });
          set((s) => ({ clientSync: { ...s.clientSync, pendingOverrides: fresh } }));

          if (!programJson || !updatedAt) return;

          // Al día: es el mismo que se importó (misma hora del servidor, sin
          // redondear) o uno anterior.
          const lastImport = clientSync.lastProgramImportedAt;
          if (lastImport && (updatedAt === lastImport || new Date(updatedAt) < new Date(lastImport))) return;

          // Build a simple diff so the modal can show what changed
          const diff = buildProgramDiff(get(), programJson, clientSync.lastAppliedStageActivation ?? null);

          // Store as pending — the user decides what to do via ProgramUpdateModal
          set((s) => ({
            clientSync: {
              ...s.clientSync,
              pendingProgramUpdate: { programJson, updatedAt, diff },
            },
          }));
        } catch {
          // Sin red: se queda con su copia y se reintenta al volver a primer plano.
        }
      },

      /**
       * Applies the pending trainer program update.
       *
       * Who owns what (spec §6.3): the counters inside the incoming program_json
       * are the TRAINER's and are always discarded — progress belongs to the
       * client. The one exception is the active stage: if the trainer activated a
       * different one since the last import, they meant it, so the client jumps
       * there and that stage starts from zero. Otherwise the client stays where
       * they were, which is why editing a program no longer sends anyone back to
       * stage 1.
       */
      applyPendingProgramUpdate: () => {
        const { clientSync, programs, profile } = get();
        const pending = clientSync.pendingProgramUpdate;
        if (!pending) return;

        const mine       = progressBlob(programs[trainerProgramOf(clientSync, profile.activeProgramId)]);
        const activation = pending.programJson?.program?.stageActivatedAt ?? null;

        get().importData(pending.programJson, { program: true, log: false }, { silent: true });

        const progId  = pending.programJson?.program?.id ?? profile.activeProgramId;
        const newProg = get().programs[progId];
        if (newProg) {
          get()._writeProgress(progId, mergeProgressOnImport({
            blob:           mine,
            program:        newProg,
            lastActivation: clientSync.lastAppliedStageActivation ?? null,
          }));
        }

        set((s) => ({
          clientSync: {
            ...s.clientSync,
            pendingProgramUpdate:   null,
            lastProgramImportedAt:  pending.updatedAt ?? new Date().toISOString(),
            lastAppliedStageActivation: activation,
            // The updated program may carry a new id — keep it in upload scope
            trainerProgramIds: [...new Set([
              ...(s.clientSync.trainerProgramIds ?? []),
              ...(pending.programJson?.program?.id ? [pending.programJson.program.id] : []),
            ])],
          },
        }));
      },

      /** Dismiss the pending update without applying it (user can apply later via settings). */
      dismissPendingProgramUpdate: () => {
        set((s) => ({
          clientSync: { ...s.clientSync, pendingProgramUpdate: null },
        }));
      },

      /**
       * Uploads the client's workout history to their trainer slot.
       * Scope-filtered for privacy: only sessions of the trainer's program(s),
       * plus free sessions logged after connecting. The rest of the client's
       * personal history never leaves the device.
       * Called whenever history or progress changes (subscriber at the end of
       * this file). Sets pendingUpload on failure y devuelve cuántos entrenos
       * quedan sin enviar.
       */
      uploadHistoryToTrainer: async () => {
        const s = get();
        const { clientSync, workoutLog, customExercises, programs, profile, deletedLogIds } = s;
        if (!clientSync.slotId || clientSync.lostAt) return; // sin entrenador, o ya lo sabe

        // Privacy-scoped slice: only trainer-program sessions + post-link free
        // sessions leave the device. Links created before trainerProgramIds
        // existed fall back to the active program (the trainer's, in the
        // standard linked flow).
        const { entries, customExercises: relevantCustom } = uploadScope(s, workoutLog, customExercises);

        // The trainer mirrors these counters instead of recomputing them from
        // `entries` — that is what keeps both sides from ever drifting, and what
        // survives the client deleting log entries (spec §3.1). The applied
        // stamp comes from clientSync, NOT from the program: the program's copy
        // can be overwritten by a local stage switch, while clientSync only
        // moves when an import actually applies an activation.
        const progress = progressBlob(
          programs[trainerProgramOf(clientSync, profile.activeProgramId)],
          clientSync.lastAppliedStageActivation ?? null,
        );

        try {
          // ponytail: las lápidas no se podan nunca; son ids, crecen poco.
          await uploadHistory(entries, relevantCustom, progress, clientSync.slotId, deletedLogIds);
          set((s) => ({
            clientSync: {
              ...s.clientSync,
              pendingUpload: false,
              // ponytail: un entreno guardado durante esta subida y con la app muerta en los 2 s siguientes no se reintenta hasta el siguiente cambio.
              uploadDue:     false,
              lastSyncedAt:  new Date().toISOString(),
              syncErrorAt:   null,
            },
          }));
        } catch (err) {
          if (err.code === 'NO_SEAT') { await get()._markClientLost(); return; }
          if (err.code === 'SLOT_CHANGED') return; // subida vieja: el asiento actual no ha fallado (E37)
          set((s) => ({
            clientSync: {
              ...s.clientSync,
              pendingUpload: true,
              syncErrorAt:   new Date().toISOString(),
            },
          }));
          // Cuántos entrenos no han llegado (E51): los de después de la última subida buena.
          const since = Date.parse(clientSync.lastSyncedAt ?? clientSync.linkedAt) || 0;
          return entries.filter((e) => e.timestamp >= since).length;
        }
      },

      /**
       * Disconnects the client from their trainer. Antes de soltar el asiento
       * intenta subir lo pendiente; si no puede, NO desconecta y devuelve
       * `{ unsent }` para que la pantalla pregunte (E51). `force` salta eso.
       *
       * Desconectarse se hace en el móvil al momento; el servidor se entera en
       * cuanto hay red (E52): sin red se desconecta igual, devuelve
       * `{ offline: true }` y `releaseDue` guarda el asiento por soltar. Un móvil
       * solo suelta el asiento que tiene (E66): si el servidor dice que el
       * cliente ya está en otro, se adopta ese, NO se desconecta y devuelve
       * `{ changed: true }`.
       */
      unlinkFromTrainer: async ({ keepProgram = false, force = false } = {}) => {
        const { clientSync } = get();
        if (!force && (clientSync.pendingUpload || clientSync.uploadDue)) {
          const unsent = await get().uploadHistoryToTrainer();
          if (unsent) return { unsent };
        }

        // Soltar el hueco en el servidor ANTES de limpiar el estado local: hace
        // falta la sesión del cliente para que la RPC sepa qué fila es suya.
        let releaseDue = null;
        if (clientSync.slotId && !clientSync.lostAt) {
          try {
            await releaseClientSlot(undefined, clientSync.slotId);
          } catch (err) {
            if (err.code === 'SLOT_CHANGED') {
              await get()._adoptSeat({ userId: await clientSessionUserId() });
              return { unsent: 0, changed: true };
            }
            if (err.code !== 'NETWORK') throw err;
            releaseDue = clientSync.slotId;
          }
        }

        // Restore previous activeProgramId if we saved one on link.
        // Skip when keepProgram=true — e.g. the user just created a new program
        // and we shouldn't overwrite it with the pre-link program.
        if (!keepProgram && clientSync.previousActiveProgramId) {
          set((s) => ({
            profile: { ...s.profile, activeProgramId: clientSync.previousActiveProgramId },
          }));
        }

        set(() => ({
          clientSync: { ...EMPTY_CLIENT_SYNC, releaseDue },
          deletedLogIds: {},   // las lápidas eran de este asiento (E68)
        }));
        return { unsent: 0, offline: !!releaseDue };
      },

      /**
       * Suelta en el servidor el asiento que `unlinkFromTrainer` soltó sin red.
       * Solo se da por soltado con éxito o con SLOT_CHANGED (el cliente ya está
       * en otro); cualquier otro error (red, 5xx, sesión…) lo deja para la
       * próxima. Una sola a la vez, y entrar en un asiento la espera (si no, la
       * suelta tardía soltaría el asiento recién ocupado): quien entra hace
       * `await get()._flushRelease()` antes. `_adoptSeat` vacía `clientSync`, y
       * con él `releaseDue`.
       */
      _flushRelease: () => {
        if (_releasing) return _releasing;
        const slotId = get().clientSync.releaseDue;
        if (!slotId) return Promise.resolve();
        _releasing = (async () => {
          try {
            await releaseClientSlot(undefined, slotId);
          } catch (err) {
            if (err.code !== 'SLOT_CHANGED') return;
          }
          set((s) => (s.clientSync.releaseDue === slotId ? { clientSync: { ...s.clientSync, releaseDue: null } } : {}));
        })().finally(() => { _releasing = null; });
        return _releasing;
      },

      // ══════════════════════════════════════════════════════════════════════
      // CLIENT SOCIAL AUTH (google | apple)
      //
      // Los nombres siguen diciendo "Google" porque el flujo nació con él y
      // `clientSync.googleLinked` está persistido en disco; el `provider` es lo
      // que decide de verdad con quién se entra. Renombrarlo obligaría a migrar
      // el estado guardado de todos los clientes ya conectados.
      // ══════════════════════════════════════════════════════════════════════

      /**
       * Reconectar en otro móvil con Google/Apple: busca el asiento de esa
       * cuenta SIN tocar la sesión de cliente de este móvil (cuenta candidata
       * en un cliente temporal). Si no tiene, `{ found: false }` y no ha
       * cambiado nada.
       *
       * Devuelve `{ found: true, slotId, userId, programName, hasRemoteHistory }`.
       */
      validateGoogleClient: async ({ provider = 'google', idToken, accessToken }) => {
        await get()._flushRelease();
        const candidate = await clientCandidateFromIdToken({ provider, idToken, accessToken });
        const seat = await seatOf(candidate.db);
        if (!seat) return { found: false };
        if (!seat.programJson) throw new Error(i18n.t('trainer.errNoProgramYet'));
        _clientCandidate = candidate;
        return {
          found:            true,
          slotId:           seat.slotId,
          userId:           candidate.userId,
          programName:      seat.programJson?.program?.name ?? 'Programa',
          hasRemoteHistory: !!seat.historyUpdatedAt,
        };
      },

      /**
       * Confirma la reconexión: la cuenta candidata pasa a ser la de cliente de
       * este móvil. Si este móvil ocupaba otro asiento con su identidad
       * anterior, se suelta (un cliente, un asiento).
       */
      confirmGoogleReconnect: async ({ googleUserId, provider = 'google', mergeHistory = false }) => {
        await get()._flushRelease();
        const candidate = _clientCandidate;
        if (candidate?.userId !== googleUserId) throw new Error(i18n.t('trainer.errGoogle'));
        const current = await clientSessionUserId();
        if (current && current !== candidate.userId) await releaseClientSlot().catch(() => {});
        await adoptClient(candidate);
        _clientCandidate = null;
        await get()._adoptSeat({ userId: candidate.userId, provider, mergeHistory });
      },

      /**
       * Vincula Google/Apple al cliente conectado: su asiento pasa de la
       * identidad anónima a esa cuenta, y así sobrevive a reinstalar.
       *
       * Con dos pruebas, una por cuenta: la sesión anónima (la viva) OFRECE su
       * asiento y la de Google lo ACEPTA (E29), y si esa cuenta ocupaba otro (de
       * antes), lo suelta ella misma con su sesión (la candidata) antes. Solo al
       * final se instala la nueva.
       */
      linkGoogleForClient: async ({ provider = 'google', idToken, accessToken }) => {
        const { clientSync } = get();
        if (!clientSync.slotId) throw new Error(i18n.t('trainer.errNotConnected'));
        const candidate = await clientCandidateFromIdToken({ provider, idToken, accessToken });
        const current = await clientSessionUserId();

        if (current !== candidate.userId) {
          const old = await seatOf(candidate.db);
          // Si el asiento ya es de esa cuenta, el traspaso se hizo y se cortó después: se sigue (E54, R-C7).
          if (old?.slotId !== clientSync.slotId) {
            // Antes de soltar nada, ¿tiene este móvil asiento que traspasar? (E54, R-B1)
            if (!(await seatOf())) throw Object.assign(new Error(i18n.t('trainer.lostTitle')), { code: 'NO_SEAT' });
            if (old) await releaseClientSlot(candidate.db);
            await offerTransfer('seat', candidate.userId);
            await acceptTransfer('seat', current, candidate.db);
          }
        }
        await adoptClient(candidate);

        set((s) => ({
          clientSync: {
            ...s.clientSync,
            supabaseUserId: candidate.userId,
            googleLinked:   true,
            linkedProvider: provider,
            lostAt:         null,
          },
        }));
        if (clientSync.pendingUpload || clientSync.uploadDue) await get().uploadHistoryToTrainer();
      },

      // ══════════════════════════════════════════════════════════════════════
      // BORRADO DE CUENTA
      // ══════════════════════════════════════════════════════════════════════

      /**
       * ¿Hay algo que borrar en el servidor? En modo sin conexión no existe
       * ninguna cuenta, y la pantalla tiene que decirlo en vez de ofrecer un
       * botón que no haría nada.
       */
      hasRemoteAccount: () => {
        const { trainerSync, clientSync } = get();
        const asTrainer = !!trainerSync.mode && trainerSync.mode !== 'offline';
        return asTrainer || !!clientSync.slotId;
      },

      /**
       * Borra del servidor TODO lo de este móvil: la cuenta de entrenador y la
       * identidad de cliente, cada una con su sesión (cada Edge Function solo
       * borra a quien llama). Requisito de la App Store 5.1.1(v).
       *
       * Qué NO hace, a propósito (es lo que promete la hoja):
       *  - No borra nada de este móvil: historial, programas, ejercicios ni
       *    clientes. Los que tenían app pasan a «sin app», con sus datos.
       *  - No se lleva el Pro: sale de RevenueCat (`logOut`) para que la
       *    siguiente cuenta no herede la compra, pero vuelve con «Restaurar».
       *
       * Si la sesión de entrenador no se puede rehacer (Google/Apple caducado)
       * lanza TRAINER_LOGIN_NEEDED antes de borrar nada: borrar a medias dejaría
       * la cuenta viva en el servidor creyendo que ya no existe.
       * Si falla entre las dos, volver a pulsar sigue: una cuenta de entrenador que ya no existe se salta (E56).
       */
      deleteAccount: async () => {
        const { trainerSync } = get();
        if (trainerSync.userId) {
          try {
            await _ensureTrainerSession(trainerSync);
            await deleteTrainerUser();
          } catch (err) {
            // La cuenta ya no existe (un intento anterior la borró y se cortó): se sigue con la de cliente (E56).
            const gone = err?.code === 'TRAINER_CODE_NOT_FOUND' || (err?.context?.status === 401 && await trainerUserGone());
            if (!gone) throw err;
          }
        }
        await signOutTrainer().catch(() => {});
        await get()._purchasesLogOut();
        set((s) => ({
          trainerLoginNeeded: false,
          _proPending: null,
          profile: { ...s.profile, proTransferLeft: 0 },
          trainerSync: {
            ...s.trainerSync,
            mode: 'offline', code: null, userId: null, email: null,
            trainerName: null, lastSeenSessionsCount: {}, deletedSlotIds: [],
          },
          clients: Object.fromEntries(Object.entries(s.clients).map(([id, c]) => [id, c.slotId ? {
            ...c, ...NO_SLOT,
            programDirty: false, overridesDirty: false, programUploadedSig: null, sendPending: undefined,
          } : c])),
        }));
        _syncRetryTimer();

        // Con el mismo usuario en los dos papeles la primera llamada ya lo borró (E33)
        const clientId = await clientSessionUserId();
        if (clientId && clientId !== trainerSync.userId) await deleteClientUser();
        await signOutClient().catch(() => {});
        set({ clientSync: { ...EMPTY_CLIENT_SYNC }, deletedLogIds: {} });

        return { ok: true };
      },

      // ══════════════════════════════════════════════════════════════════════
      // REVENUECAT / PURCHASES
      // ══════════════════════════════════════════════════════════════════════

      /** Returns the Purchases instance or null if the native module isn't loaded (Expo Go). */
      _getRC: () => {
        try { return require('react-native-purchases').default; } catch { return null; }
      },

      /**
       * M01-01: el App User ID de RevenueCat es la cuenta del entrenador
       * (`trainerSync.userId`), así el Pro sigue a la cuenta y no a la
       * instalación: cruza de Android a iPhone y vuelve al reinstalar sin pulsar
       * Restaurar (spec M01 §3). Lo llaman las acciones de CUENTA DE
       * ENTRENADOR al entrar; al arrancar ya entra con `configure({ appUserID })`.
       *
       * Anónimo → cuenta: RevenueCat funde la compra solo. Cuenta A → cuenta B
       * (código → Google) NO: la compra se queda en A. Si este móvil tenía Pro
       * y B no lo trae, `restorePurchases` la mueve a B (Restore Behavior =
       * transferir, en el dashboard). Solo con `switched` —un cambio de cuenta de
       * verdad, no el arranque—, porque en iOS restaurar puede pedir la
       * contraseña del Apple ID, y al arrancar «tenía Pro y ya no» es casi
       * siempre una suscripción caducada.
       */
      syncPurchaserId: async (userId, { switched = false } = {}) => {
        const RC = get()._getRC();
        if (!RC || !userId) return;
        // N-09/N-11: el pendiente es de una cuenta. De otra se borra; el de la compra anónima pasa a la cuenta (RevenueCat la funde)
        const pend = get()._proPending;
        if (pend && pend.userId !== userId) set({ _proPending: pend.userId == null ? { userId } : null });
        try {
          if (!(await RC.isConfigured())) return; // sin clave o build preview
          const wasPro = get().profile.isPro;
          // «PRO por traspasar»: si logIn o restaurar fallan, App.js reintenta al arrancar (E45)
          if (switched && wasPro) {
            set((s) => ({ profile: { ...s.profile, proTransferLeft: 2 } }));
          }
          const { customerInfo } = await RC.logIn(userId);
          if (get()._applyCustomerInfo(customerInfo) || !(switched && wasPro)) return;
          get()._applyCustomerInfo(await RC.restorePurchases());
        } catch (err) {
          console.warn('[RevenueCat] logIn:', err?.message);
        }
      },

      /** Suelta la cuenta en RevenueCat. Falla si ya es anónimo: no importa. */
      _purchasesLogOut: async () => {
        const RC = get()._getRC();
        if (!RC) return;
        try {
          if (!(await RC.isConfigured())) return;
          await RC.logOut();
        } catch (e) {
          if (e?.code !== RC.PURCHASES_ERROR_CODE.LOG_OUT_ANONYMOUS_USER_ERROR) {
            // La cuenta se va a borrar: el PRO vuelve con Restaurar
            set((s) => ({ profile: { ...s.profile, isPro: false } }));
            return;
          }
        }
        await get().checkProStatus();
      },

      /**
       * Único punto que vuelca un customerInfo en el perfil (E46). Una respuesta
       * más nueva (`requestDate`) que la última aplicada manda. Si no lo es —la
       * caché del SDK, o ningún `info` por falta de red— solo puede mantener el
       * PRO mientras `proStillValid` lo diga (R-E5); y una respuesta vieja que
       * llega tarde no pisa a una nueva (E45-c). Devuelve el `isPro` resultante.
       */
      _applyCustomerInfo: (info) => {
        const p = get().profile;
        const at = Date.parse(info?.requestDate);
        const ent = info?.entitlements.active[RC_PRO_ENTITLEMENT];
        const patch = at > (p.proCheckedAt ?? 0)
          ? {
            isPro: !!ent, proCheckedAt: at,
            proExpiresAt: ent?.expirationDateMillis ?? null,
            proLifetime: !!ent && ent.expirationDateMillis == null,
            ...(ent ? { proTransferLeft: 0 } : {}),
          }
          : { isPro: !!p.isPro && proStillValid(p, Date.now()) };
        set((s) => ({ profile: { ...s.profile, ...patch } }));
        const pend = get()._proPending;
        if (pend && patch.isPro) {
          set({ _proPending: null });
          // E82: «PRO activado» solo si llega en la cuenta que pagó
          if (pend.userId === (get().trainerSync.userId ?? null)) get().showToast(i18n.t('paywall.proActivated'), 3000, 'success');
        }
        return patch.isPro;
      },

      /**
       * Fetches the current entitlements from RevenueCat and syncs isPro.
       * Call on app launch (after RC is configured), on foreground and after purchase/restore.
       */
      checkProStatus: async () => {
        const RC = get()._getRC();
        if (!RC || !(await RC.isConfigured())) return get().profile.isPro;
        try {
          return get()._applyCustomerInfo(await RC.getCustomerInfo());
        } catch {
          return get()._applyCustomerInfo(null);
        }
      },

      /**
       * Qué plan Pro tiene este móvil, para la página «Mi cuenta» (M03-02 §6.4).
       * Sin persistir: se mira al abrir la página. `kind`: 'annual' (con
       * caducidad), 'lifetime' (sin ella) o 'gift' (entitlement regalado desde
       * RevenueCat, `store === 'PROMOTIONAL'`). Sin módulo nativo (Expo Go), sin
       * Pro activo o con error devuelve `null`.
       */
      getProDetails: async () => {
        const RC = get()._getRC();
        if (!RC) return null;
        try {
          const info = await RC.getCustomerInfo();
          const ent  = info.entitlements.active[RC_PRO_ENTITLEMENT];
          if (!ent) return null;
          return {
            kind: ent.store === 'PROMOTIONAL' ? 'gift' : ent.expirationDate ? 'annual' : 'lifetime',
            expiresAt:     ent.expirationDate ?? null,
            store:         ent.store ?? null,
            managementURL: info.managementURL ?? null,
          };
        } catch {
          return null;
        }
      },

      /** Fetches the current RevenueCat offering. Returns null if unavailable. */
      getOffering: async () => {
        const RC = get()._getRC();
        if (!RC) return null;
        try {
          const offerings = await RC.getOfferings();
          return offerings.current ?? null;
        } catch {
          return null;
        }
      },

      /**
       * Ids de producto cuya oferta de introducción puede usar este usuario.
       * Apple solo la da a quien nunca la tuvo ni se suscribió a ese grupo; en
       * Android el estado sale UNKNOWN pero Play ya solo trae `introPrice` si
       * vale, así que solo se descartan INELIGIBLE y NO_INTRO_OFFER_EXIST.
       */
      getIntroEligible: async (products) => {
        const RC = get()._getRC();
        const ids = products.filter((p) => p?.introPrice).map((p) => p.identifier);
        if (!RC || !ids.length) return new Set();
        try {
          const res = await RC.checkTrialOrIntroductoryPriceEligibility(ids);
          const S = RC.INTRO_ELIGIBILITY_STATUS;
          return new Set(ids.filter((id) => ![S.INTRO_ELIGIBILITY_STATUS_INELIGIBLE, S.INTRO_ELIGIBILITY_STATUS_NO_INTRO_OFFER_EXISTS].includes(res[id]?.status)));
        } catch {
          return new Set();
        }
      },

      /** Purchases a RevenueCat Package. Returns { ok, isPro }, { ok: false, pending } or { ok: false, cancelled } / { ok: false, error, action } (M04-03: texto propio, nunca el de la tienda). */
      purchasePackage: async (pkg) => {
        const RC = get()._getRC();
        if (!RC) return { ok: false, error: i18n.t('paywall.errUnavailable'), action: 'ok' };
        if (get()._proPending) return { ok: false, pending: true }; // N-11: con un pago en camino no se vuelve a la tienda
        const pending = () => ({ userId: get().trainerSync.userId ?? null });
        try {
          const { customerInfo } = await RC.purchasePackage(pkg);
          // Sin PRO en la respuesta, no se dice «hecho»: lo pondrá el listener de App.js cuando llegue
          if (get()._applyCustomerInfo(customerInfo)) return { ok: true, isPro: true };
          set({ _proPending: pending() });
          return { ok: false, pending: true };
        } catch (e) {
          if (e?.userCancelled) return { ok: false, cancelled: true };
          if (e?.code === RC.PURCHASES_ERROR_CODE.PAYMENT_PENDING_ERROR) { set({ _proPending: pending() }); return { ok: false, pending: true }; }
          // Already purchased — restore entitlements instead of showing error
          if (e?.code === RC.PURCHASES_ERROR_CODE.PRODUCT_ALREADY_PURCHASED_ERROR) {
            if (await get().restorePurchases({ silent: true })) return { ok: true, isPro: true };
            // E81: la tienda dice que ya la tiene y aquí no hay PRO: está en otra cuenta de la tienda
            return { ok: false, error: i18n.t('paywall.errOtherStoreAccount', { store: storeName() }), action: 'ok' };
          }
          console.warn('[purchase]', e?.code, e?.message);
          return { ok: false, ...explainPurchaseError(RC, e) };
        }
      },

      /** Restores previous purchases and syncs isPro. `silent`: sin avisos (el reintento de arranque, E45). */
      restorePurchases: async ({ silent = false } = {}) => {
        const RC = get()._getRC();
        if (!RC) return false;
        try {
          const isPro = get()._applyCustomerInfo(await RC.restorePurchases());
          // N-11: restaurar y no encontrar nada borra el pendiente (el reintento silencioso de arranque no: la tienda aún puede confirmarlo)
          if (!isPro && !silent) set({ _proPending: null });
          if (!silent) {
            const none = i18n.t('paywall.restoreNone') + ' ' + i18n.t('paywall.restoreNoneHint', { store: storeName() });
            get().showToast(isPro ? i18n.t('paywall.restored') : none, isPro ? 2200 : 4000, isPro ? 'success' : 'neutral');
          }
          return isPro;
        } catch (e) {
          console.warn('[restore]', e?.code, e?.message);
          if (!silent) {
            const net = e?.code === RC.PURCHASES_ERROR_CODE.NETWORK_ERROR;
            get().showToast(i18n.t(net ? 'paywall.restoreErrorNetwork' : 'paywall.restoreError'), 2600, 'error');
          }
          return false;
        }
      },

      /**
       * Lista y descarga, dentro de `_withDriveToken` para que un token caducado
       * se renueve. `DriveBackupScreen` las hacía a pelo con el token de
       * SecureStore: pasada la hora que dura, listar devolvía 401, la pantalla
       * se lo tragaba y decía "no hay copias" con treinta en Drive.
       */
      listDriveBackups: async () => get()._withDriveToken(async (token) => {
        const folderId = get().driveBackup.folderId ?? (await findOrCreateFolder(token));
        return listBackups(token, folderId);
      }),

      downloadDriveBackup: async (fileId) =>
        get()._withDriveToken((token) => downloadBackup(token, fileId)),

      /** Deletes all backup files from Drive and resets lastBackup metadata. */
      deleteDriveBackups: async () => {
        // Dentro de `_withDriveToken` como las demás: leía el token a pelo y
        // hacía `return` en silencio si no estaba, así que pasada una hora
        // "borrar todas las copias" no borraba nada y no decía ni mu.
        await get()._withDriveToken(async (token) => {
          const folderId = get().driveBackup.folderId;
          if (folderId) await deleteAllBackups(token, folderId);
        });
        set((s) => ({
          driveBackup: { ...s.driveBackup, lastBackup: null, lastBackupFile: null },
        }));
        // Borrar la config antes de reescribirla: el sync adopta la fecha más
        // reciente de las dos, y aquí queremos justo lo contrario — que no
        // quede ninguna.
        await SecureStore.deleteItemAsync('drive_backup_config').catch(() => {});
        await get()._syncDriveConfigToSecureStore();
      },
    }),

    // ── Persist configuration ────────────────────────────────────────────────
    {
      // La tarea de fondo lee esta misma clave para armar el backup, así que
      // vive en el módulo compartido: renombrarla aquí la rompería en silencio.
      name: BACKUP_STORAGE_KEY,
      storage: persistStorage,
      // `activeSession` NO está aquí: vive en `SESSION_STORAGE_KEY`. Sacarla no
      // basta por sí solo — hace falta además el corte de escritura de
      // `persistStorage`, porque zustand escribe en cada `set()` pase lo que pase.
      partialize: (state) => ({
        profile: state.profile,
        workoutLog: state.workoutLog,
        clientLogs: state.clientLogs,
        deletedLogIds: state.deletedLogIds,
        deletedClientLogIds: state.deletedClientLogIds,
        customExercises: state.customExercises,
        blockPresets: state.blockPresets,
        stageBannerSnooze: state.stageBannerSnooze,
        programs: state.programs,
        sessionTemplates: state.sessionTemplates,
        clients:     state.clients,
        tagRegistry: state.tagRegistry,
        metrics:     state.metrics,
        goalRegistry: state.goalRegistry,
        exerciseAliases: state.exerciseAliases,
        driveBackup: state.driveBackup,
        trainerSync: state.trainerSync,
        clientSync:  state.clientSync,   // persisted so the client stays connected across restarts
        theme:       state.theme,        // active UI theme
        onboardingFlow: state.onboardingFlow,   // O03: matar la app a mitad vuelve a la misma pantalla
        _proPending: state._proPending,         // I04-05: el pago en camino sobrevive a cerrar la app
      }),
      onRehydrateStorage: () => (state, error) => {
        // Zustand calls this with (undefined, error) when the storage read
        // fails, and re-calls it the same way if this callback itself throws
        // (zustand/middleware.js:439). Either path used to skip the
        // `_hasHydrated` flag below, and RootNavigator blocks the render until
        // it flips → permanently blank screen with no way out from inside the
        // app. Everything runs inside try/finally so the flag always lands.
        try {
          if (error) {
            console.warn('[rehydrate] AsyncStorage read failed:', error);
            // Keep the unreadable blob: the first set() after boot overwrites
            // it, and it may still hold recoverable clients/programs.
            // ponytail: relies on AsyncStorage dispatching in call order, so
            // this getItem lands before the setItem that the setState below
            // triggers. If that ever proves flaky, snapshot on write instead.
            AsyncStorage.getItem(BACKUP_STORAGE_KEY)
              .then((raw) => raw && AsyncStorage.setItem(`${BACKUP_STORAGE_KEY}_corrupt`, raw))
              .catch(() => {});
          }
          if (!state) return;   // `finally` still runs

          // «Nuevo programa» desde la app no se retoma (O03 §25.4.7): lo ya
          // creado sigue en Programa. Sin esto arrancaría en el recorrido.
          if (state.onboardingFlow?.entry === 'newProgram') state.onboardingFlow = null;

          // Un PRO guardado sin fecha empieza a contar sus 20 días sin red ahora (R-E5)
          const pro = state.profile;
          if (pro?.isPro && pro.proExpiresAt == null && !pro.proLifetime) pro.proExpiresAt = Date.now();

          // Apply language from persisted profile
          if (state.profile?.language) {
            i18n.changeLanguage(state.profile.language);
          }

          // La caducidad de 12 h de la sesión en curso se mudó al `finally`,
          // con la sesión: ya no viene en el estado que rehidrata zustand.

          // migración pre-publicación
          // Una sola capa de sesiones (spec §4.2). `userPrograms` era la capa de
          // ediciones sobre los originales de semilla; desde que todo lo que
          // crea el usuario nace ya en `sessionTemplates`, la capa dejó de
          // significar nada — y con ella el botón "Restaurar sesión original",
          // que devolvía la sesión al estado vacío en que nació. Gana
          // `userPrograms`, que es el estado que el usuario ve hoy.
          if (state.userPrograms) {
            state.sessionTemplates = { ...(state.sessionTemplates ?? {}), ...state.userPrograms };
            delete state.userPrograms;
          }

          // migración pre-publicación
          // `owner` + `kind` sustituyen a `mode`, `clientId` y las listas
          // (`docs/specs/P03-program-model.md` §3.1). Va la PRIMERA: la migración de
          // `clientLogs` de abajo necesita saber de quién es cada programa, y ya
          // no lo lee de `programIds`. Idempotente, como las demás.
          if (state.programs) {
            // `programIds` sigue existiendo AQUÍ, y es la autoridad de reserva:
            // un programa con `mode:'managed'` y sin `clientId` (los hubo) sólo
            // se puede atribuir por la lista de su cliente.
            const ownerByProgram = {};
            Object.values(state.clients ?? {}).forEach((c) => {
              (c.programIds ?? []).forEach((pid) => { ownerByProgram[pid] ??= c.id; });
            });
            Object.values(state.programs).forEach((p) => {
              if (p.owner) return;                            // ya migrado
              p.owner = p.clientId ?? ownerByProgram[p.id] ?? 'me';
              p.kind  = p.mode === 'template' ? 'template' : 'program';
              delete p.mode;
              delete p.clientId;
            });
            Object.values(state.clients ?? {}).forEach((c) => { delete c.programIds; });
            if (state.profile) delete state.profile.secondaryProgramIds;
          }

          // Migrate: split client entries out of the personal workoutLog (one-time).
          // Runs only when clientLogs doesn't exist yet (first launch after update).
          if (!state.clientLogs) {
            state.clientLogs = {};
            const { personalLog, clientEntries } = splitClientLogEntries(
              state.workoutLog, state.programs,
            );
            if (Object.keys(clientEntries).length) {
              state.workoutLog = personalLog;
              Object.entries(clientEntries).forEach(([cid, entries]) => {
                state.clientLogs[cid] = entries.sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));
              });
            }
          }

          // Default the next-session overrides map on older persisted state.
          if (state.clientSync && !state.clientSync.pendingOverrides) state.clientSync.pendingOverrides = {};
          // Lo preparado de antes → cola de uno (P24-06). Idempotente.
          if (state.clientSync) state.clientSync.pendingOverrides = migrateOverrides(state.clientSync.pendingOverrides);
          Object.values(state.clients ?? {}).forEach((c) => { if (c.nextOverrides) c.nextOverrides = migrateOverrides(c.nextOverrides); });

          // Migrate: every program owns at least one stage
          // (`docs/specs/P06-stage-planner.md` §3). The migrated stage gets
          // `durationWeeks: null` — "no limit" — which is exactly how a
          // stage-less program behaved, so nobody's running program suddenly
          // grows an ending. Idempotent, so it costs nothing on later launches.
          if (state.programs) {
            Object.entries(state.programs).forEach(([id, p]) => {
              const staged = ensureStages(p);
              if (staged !== p) state.programs[id] = staged;
            });

            // migración pre-publicación
            // Ciclos → semanas (P08-weeks-model.md §5.4): los contadores de ciclos
            // pasan a sesiones y fechas. VA DESPUÉS de `ensureStages`: necesita
            // las sesiones de la etapa en curso para saber cuánto era un ciclo.
            // Idempotente — un programa ya migrado sale igual.
            Object.entries(state.programs).forEach(([id, p]) => {
              state.programs[id] = normalizeProgress(p);
            });

            // migración pre-publicación
            // Muere el espejo `program.days` (`P03-program-model.md` §5). VA DESPUÉS
            // de `ensureStages`, que es justo quien lo lee para armar la etapa
            // de un programa antiguo: al revés, esos programas se quedarían sin
            // sesiones. A partir de aquí los días viven en su etapa y en ningún
            // otro sitio.
            Object.values(state.programs).forEach((p) => { delete p.days; });
          }

          // Migrate string tags → tagRegistry IDs
          if (!state.tagRegistry) state.tagRegistry = [];
          const needsTagMigration = Object.values(state.clients ?? {}).some(
            (c) => (c.tags ?? []).some((t) => !String(t).startsWith('tag_'))
          );
          if (needsTagMigration) {
            const nameToId = {};
            Object.values(state.clients ?? {}).forEach((c) => {
              (c.tags ?? []).forEach((t) => {
                if (!String(t).startsWith('tag_') && !nameToId[t]) {
                  const id = 'tag_' + Math.random().toString(36).slice(2, 10);
                  state.tagRegistry.push({ id, name: String(t) });
                  nameToId[t] = id;
                }
              });
            });
            Object.values(state.clients ?? {}).forEach((c) => {
              if (c.tags?.length) c.tags = c.tags.map((t) => nameToId[t] ?? t);
            });
          }

          // Migrate hex colors → CSS vars
          const HEX_TO_VAR = {
            '#e8ff47': 'var(--day1)', '#E8FF47': 'var(--day1)',
            '#ff6b35': 'var(--day2)', '#FF6B35': 'var(--day2)',
            '#7eb8ff': 'var(--day3)', '#7EB8FF': 'var(--day3)',
            '#a78bfa': 'var(--day4)', '#A78BFA': 'var(--day4)',
            '#34d399': 'var(--day5)', '#34D399': 'var(--day5)',
            '#f472b6': 'var(--day6)', '#F472B6': 'var(--day6)',
          };
          const migrateTemplates = (map) => {
            if (!map) return;
            Object.values(map).forEach((tpl) => {
              if (tpl?.color && HEX_TO_VAR[tpl.color]) tpl.color = HEX_TO_VAR[tpl.color];
            });
          };
          migrateTemplates(state.sessionTemplates);

          // migración pre-publicación
          // Las plantillas de sesión libre pasan a ser sesiones libres de verdad
          // (T06-free-sessions.md §4.5). Una sola vez: la clave se borra.
          if (state.freeSessionPresets) {
            const lib = { ...EXERCISE_LIBRARY, ...(state.customExercises ?? {}) };
            state.sessionTemplates = {
              ...(state.sessionTemplates ?? {}),
              ...freeTemplatesFromPresets(state.freeSessionPresets, lib),
            };
            delete state.freeSessionPresets;
          }

          // Los ejercicios repetidos por agarre se juntaron en uno con su
          // variante (P09-exercise-variants.md §3.3): plantillas, historial, alias
          // y prescripciones pasan al id nuevo. Idempotente.
          migrateExerciseRefs(state, EXERCISE_LIBRARY);

          // Lo que pide cada ejercicio pasa a filas (P24-03). Idempotente.
          Object.assign(state, migratePersistedExConfigs(state, EXERCISE_LIBRARY));

          // Cada etapa con su `id`, y los entrenos con la `rx` de lo que se pidió ese día (P24-04).
          // Idempotente. VA DESPUÉS de las etapas: `stageId` sale de ellas.
          if (state.programs) Object.entries(state.programs).forEach(([id, p]) => { state.programs[id] = withStageIds(p); });
          const logMigrated = (log) => (log ? log.map((e) => migrateLogEntry(e, state.programs ?? {})) : log);
          state.workoutLog = logMigrated(state.workoutLog);
          if (state.clientLogs) Object.keys(state.clientLogs).forEach((cid) => { state.clientLogs[cid] = logMigrated(state.clientLogs[cid]); });

          // Color de identidad a los clientes que no lo tienen, en orden de alta
          // (C08-clientes-dashboard.md §3.3). Idempotente.
          if (state.clients) state.clients = withIdentityColors(state.clients);

          // Las banderas `sync*` de la ficha pasan a los cinco hechos del hueco (C10-01
          // §4.1). Idempotente: una ficha que ya tiene `seated` no se toca.
          if (state.clients) state.clients = migrateClientLinks(state.clients, state.trainerSync);

        } catch (e) {
          console.warn('[rehydrate] migration failed, booting with what loaded:', e);
        } finally {
          // La sesión en curso ya no viene en el estado rehidratado: se lee de
          // su propia clave, y eso es asíncrono. `_initialRoute` depende de si
          // hay sesión abierta, así que el flag de hidratación baja DENTRO de la
          // promesa. La garantía del fallo 1 —`_hasHydrated` acaba en `true`
          // pase lo que pase— se mantiene porque va en el `.finally()` de la
          // cadena, que corre también si la lectura revienta.
          AsyncStorage.getItem(SESSION_STORAGE_KEY)
            .then((raw) => {
              if (!raw) return;
              const activeSession = JSON.parse(raw);
              // La sesión en curso guarda series por id: si se abrió con la
              // versión anterior, sus claves siguen al ejercicio juntado.
              migrateExerciseRefs({ activeSession }, EXERCISE_LIBRARY);
              useStore.setState({ activeSession });
            })
            .catch((e) => console.warn('[rehydrate] sesión en curso ilegible:', e))
            .finally(() => {
              // Caducidad de 12 h, para que la app no abra siempre en Workout
              // tras cerrarla a mitad de sesión. Vivía en el bloque de
              // migraciones; se muda aquí con la sesión. Se evalúa la sesión
              // resultante venga de donde venga: de la clave nueva, o del blob
              // de una instalación anterior a este cambio, que todavía la trae
              // dentro y que el merge de zustand deja puesta.
              const abierta = useStore.getState().activeSession;
              if (abierta?.templateId
                  && Date.now() - (abierta.startedAt ?? 0) > 12 * 60 * 60 * 1000) {
                // Borrar la clave es trabajo de la suscripción de abajo, que ve
                // el `templateId` a null y la quita. Aquí sólo se vacía.
                useStore.setState({ activeSession: INITIAL_ACTIVE_SESSION });
              }

              // Las migraciones de arriba mutan el estado rehidratado sin
              // cambiar las referencias de primer nivel. Sin este reset, la
              // primera escritura posterior las vería "iguales" y las
              // descartaría, y volverían a ejecutarse en cada arranque. Son
              // idempotentes, así que no se rompe nada — pero es un silencio
              // caro de diagnosticar.
              lastPersisted = null;

              // Determine the initial screen. We set _hasHydrated + _initialRoute so
              // RootNavigator can mount the Stack with the correct initialRouteName
              // without any setTimeout / navigateTo race condition.
              //
              // Read the live store, not `state`: on the success path they are the
              // same object (middleware.js:431 passes get()), and on the failure
              // path `state` is undefined while the store still holds the initial
              // state — which routes to Start, same as a fresh install.
              const s = useStore.getState();
              const hasProgram     = s.profile?.activeProgramId && s.programs?.[s.profile.activeProgramId];
              const initialRoute = initialRouteFor({
                flow:                s.onboardingFlow,
                onboardingCompleted: s.profile?.onboardingCompleted,
                hasProgram:          !!hasProgram,
                hasActiveSession:    !!s.activeSession?.templateId,
              });

              // Instalación limpia: el recorrido nace aquí, no al montar la
              // pantalla (que lo reiniciaría al cerrarse).
              useStore.setState({
                _hasHydrated: true,
                _initialRoute: initialRoute,
                ...(initialRoute === 'Start' && !s.onboardingFlow ? { onboardingFlow: newFlow('first') } : {}),
              });
              // La sesión única de antes pasa al papel que le toca (C09 §2.1).
              migrateLegacySession({ trainerUserId: s.trainerSync?.userId, clientUserId: s.clientSync?.supabaseUserId });
            });
        }
      },
    }
  )
);

// La sesión en curso, persistida por su cuenta. Sólo cuando cambia, y sólo
// ella: ~5 KB por escritura en vez del blob entero.
useStore.subscribe((s, prev) => {
  if (s.activeSession === prev.activeSession) return;
  if (!s.activeSession?.templateId) {
    AsyncStorage.removeItem(SESSION_STORAGE_KEY).catch(() => {});
  } else {
    // ponytail: una escritura por tecla, pero de ~5 KB en vez de megabytes. Si
    // en dispositivo se notara, throttle de cola de 500 ms aquí y en ningún
    // otro sitio.
    AsyncStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(s.activeSession))
      .catch(() => {});
  }
});

// Lo que el entrenador espeja del cliente —historial y progreso— sube cuando
// CAMBIA, no solo al guardar una sesión: el RPE del recap, avanzar de etapa o
// aplicar un programa también cuentan (docs/specs/C04-qa-sep-conexion.md §3).
// En el móvil del entrenador `slotId` es null y no hace nada.
// `uploadDue` (persistido) se marca al programar: si la app muere dentro de la
// espera, el reintento de `checkAndPullProgramUpdates` sube (E51). No es
// `pendingUpload`: ese enciende el aviso de error de AppHeader.
const UPLOAD_DEBOUNCE_MS = 2000;
let uploadTimer = null;
useStore.subscribe((s, prev) => {
  // Sin hidratar: rehidratar cambia `workoutLog` de [] al persistido y
  // subiría el log en cada arranque. Con slotId recién estrenado: vincularse
  // no ha subido nunca, y el cliente que rechazó fusionar su historial pisaría
  // la copia del hueco con su log local nada más entrar.
  const slotId = s.clientSync?.slotId;
  if (!slotId || slotId !== prev.clientSync?.slotId || !prev._hasHydrated) return;
  const pid = s.profile?.activeProgramId;
  const changed = s.workoutLog !== prev.workoutLog
    || pid !== prev.profile?.activeProgramId
    || s.clientSync.lastAppliedStageActivation !== prev.clientSync.lastAppliedStageActivation
    || progressChanged(s.programs?.[pid], prev.programs?.[pid]);
  if (!changed) return;
  if (!s.clientSync.uploadDue) useStore.setState((st) => ({ clientSync: { ...st.clientSync, uploadDue: true } }));
  clearTimeout(uploadTimer);
  uploadTimer = setTimeout(() => {
    useStore.getState().uploadHistoryToTrainer().catch(() => {});
  }, UPLOAD_DEBOUNCE_MS);
});

// El invitado (C28 §4.0.4) no tiene aviso de cambios: lo que quede pendiente se
// le sube solo, venga de donde venga (asignar, editar, sesiones libres,
// prescribir). Un solo suscriptor en vez de una llamada en cada acción. Si falla,
// el flag se queda y el siguiente cambio de `clients` —el refresco de los huecos
// al volver a Clientes— lo reintenta.
// M01 §4.6: con Pro la elección de «con quién sigues» no pinta nada, y si se
// quedara guardada, la próxima caducidad la daría por buena sin preguntar —con
// los clientes nuevos de esa temporada congelados de oficio—.
useStore.subscribe((s, prev) => {
  if (s.profile.isPro && !prev.profile.isPro && s.profile.freeClientIds?.length) {
    useStore.setState((st) => ({ profile: { ...st.profile, freeClientIds: [] } }));
  }
});

// R-E4 (E40): la elección persiste. Sin Pro y sin elección hecha, si lo que había
// cabía y con lo que entra ya no, lo que había queda elegido y se congela solo lo
// nuevo. Sin lista anterior (reinstalar, rehidratar) no hay nada que guardar y
// sale la hoja. Venir de Pro es la primera caducidad: la decide la hoja (M01 §4.6).
useStore.subscribe((s, prev) => {
  if (s.clients === prev.clients || s.profile.isPro || prev.profile.isPro) return;
  // Una lista vieja no cuenta: si lo de antes cabía, todos estaban activos. Solo
  // manda una elección hecha en este mismo cambio.
  if (s.profile.freeClientIds !== prev.profile.freeClientIds) return;
  // Los dos con la cuenta de ahora: entrar o salir de la cuenta cambia cómo cuentan, no lo que hay.
  const plan = (clients) => Object.values(forPlan(clients, s.trainerSync.userId, s.ui.linking));
  if (!fitsFree(plan(prev.clients)) || fitsFree(plan(s.clients))) return;
  const kept = Object.keys(prev.clients).filter((id) => s.clients[id]);
  if (kept.length) useStore.setState((st) => ({ profile: { ...st.profile, freeClientIds: kept } }));
});

// El «programa de entrada» del invitado (N-06): nadie está sentado aún, así que sube
// solo, con una espera. Pasa por `_send`, igual que todo envío; si falla por red queda
// en cola. Lo que ya está en cola lo manda la cola, no este suscriptor.
const INVITED_DEBOUNCE_MS = 1500;
const invitedTimers = {};
useStore.subscribe((s, prev) => {
  if (s.clients === prev.clients || !s._hasHydrated) return;
  Object.values(s.clients).forEach((c) => {
    if (clientLink(c, s.trainerSync) !== 'invited') return;
    if (!(c.programDirty && c.activeProgramId && !c.sendPending?.program) && !(c.overridesDirty && !c.sendPending?.overrides)) return;
    clearTimeout(invitedTimers[c.id]);
    invitedTimers[c.id] = setTimeout(async () => {
      const st = useStore.getState();
      const cur = st.clients[c.id];
      if (!cur || clientLink(cur, st.trainerSync) !== 'invited') return;
      try {
        if (cur.programDirty && cur.activeProgramId && !cur.sendPending?.program) await st._send(c.id, 'program', cur.activeProgramId);
        if (cur.overridesDirty && !cur.sendPending?.overrides) await st._send(c.id, 'overrides');
      } catch {
        // Silencioso: si fue por red queda en cola; si no, se reintenta con el siguiente cambio.
      }
    }, INVITED_DEBOUNCE_MS);
  });
});

// C10-05 (D1 = A, continuo): lo que se guarda en la cuenta (fichas, programas, sesiones, ejercicios,
// etiquetas y lo apuntado) se sube cuando el entrenador deja de tocar. 5 s sin cambios y `saveClients`
// guarda lo que tenga la firma distinta. Sin bucle: el `savedSig` que escribe el propio guardado lleva
// `_ownSaveWrite` y no rearma esto, y un recorrido que no encuentra nada pendiente no escribe nada.
// Sin hidratar no: rehidratar cambia todo; el arranque guarda por su lado (App.js).
const SAVE_DEBOUNCE_MS = 5000;
let saveTimer = null;
useStore.subscribe((s, prev) => {
  if (_ownSaveWrite || !s._hasHydrated || !s.trainerSync.userId) return;
  if (s.clients === prev.clients && s.programs === prev.programs && s.sessionTemplates === prev.sessionTemplates
    && s.customExercises === prev.customExercises && s.clientLogs === prev.clientLogs && s.tagRegistry === prev.tagRegistry) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { useStore.getState().saveClients(); }, SAVE_DEBOUNCE_MS);
  saveTimer.unref?.();   // en los tests no retiene el proceso
});

// ─── Selectors ─────────────────────────────────────────────────────────────────
export const selectView        = (s) => s.ui.view;
export const selectToast        = (s) => s.ui.toast;
export const selectRestTimer    = (s) => s.ui.restTimer;
export const selectActiveSession = (s) => s.activeSession;
export const selectWorkoutLog   = (s) => s.workoutLog; // sort outside the selector to avoid new-ref loop
export const selectProfile      = (s) => s.profile;
export const selectActiveProgram = (s) => s.programs[s.profile.activeProgramId];
