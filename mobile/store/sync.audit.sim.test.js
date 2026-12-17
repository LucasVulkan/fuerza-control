/**
 * I02-03 · App: conexión y sincronización — hallazgos y reglas que cumple.
 *
 * Mismo banco que `connection.sim.test.js` (store real, SQL real en PGlite).
 * `S#` afirma lo que la app hace HOY y es un fallo respecto a la regla citada:
 * si se arregla, el test se pone rojo y se invierte. `R-xx cumple` fija lo que
 * ya está bien. Reglas: docs/specs/I02-conexion-pagos-pro.md §3.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { linkOf } from '../src/utils/clientLink';
import { createServer, createDevice, wipeDevice, createSimClient } from '../../test/supabaseSim.js';

let server;
beforeEach(async () => { server = await createServer(); });

/** `wrap(cfg, device)` deja envolver el Supabase de un móvil (parches de un test concreto). */
function simConfig(device, wrap) {
  const cfg = {
    trainerSupabase:    createSimClient(device, { storageKey: 'sb-trainer' }),
    clientSupabase:     createSimClient(device, { storageKey: 'sb-client' }),
    createTempSupabase: () => createSimClient(device, { persistSession: false }),
    migrateLegacySession: async () => {},
    sessionsReady:        async () => {},
  };
  return wrap ? wrap(cfg, device) : cfg;
}

const plain = (state) => Object.fromEntries(Object.entries(state).filter(([, v]) => typeof v !== 'function'));

async function phone(name, { device, from, wipe = false, state, wrap } = {}) {
  const dev = device ?? createDevice(server, name);
  if (wipe) wipeDevice(dev);
  vi.resetModules();
  vi.doMock('../src/config/supabase', () => simConfig(dev, wrap));
  const { useStore } = await import('./useStore.js');
  useStore.setState((s) => ({ profile: { ...s.profile, isPro: true }, _hasHydrated: true }));
  if (from) useStore.setState(plain(from.store.getState()));
  if (state) useStore.setState(state);
  return { name, device: dev, store: useStore, wrap, get s() { return useStore.getState(); } };
}
const restart = (p, state) => phone(p.name, { device: p.device, from: p, state, wrap: p.wrap });
const reinstall = (p) => phone(p.name, { device: p.device, wipe: true, wrap: p.wrap });
const google = (sub) => ({ provider: 'google', idToken: `google:${sub}` });
const apple  = (sub) => ({ provider: 'apple', idToken: `apple:${sub}` });

async function newClientWithProgram(t, name = 'Ana', programName = 'Fuerza') {
  const clientId = await t.s.createClient(name, { withApp: true });
  const programId = t.s.createProgramForClient(clientId, 2, programName, null, { openEditor: false });
  await t.s.uploadProgramToClient(clientId, programId);
  return { clientId, programId };
}
const codeOf = (t, clientId) => t.s.clients[clientId].code;
async function join(c, code, opts) { await c.s.validateClientCode(code); await c.s.linkToTrainer(code, opts); }
function entry(c, id) {
  const programId = c.s.clientSync.trainerProgramIds[0];
  const sessionTemplateId = c.s.programs[programId].stages[0].days[0].sessionTemplateId;
  return { id, programId, sessionTemplateId, timestamp: Date.now(), date: new Date().toISOString().slice(0, 10), exercises: [] };
}
const logSession = (c, id) => c.store.setState((s) => ({ workoutLog: [...s.workoutLog, entry(c, id)] }));
async function trainOnce(c, id = `e${Math.random()}`) { logSession(c, id); await c.s.uploadHistoryToTrainer(); }
async function programReaches(t, c, clientId, programName) {
  const programId = t.s.createProgramForClient(clientId, 1, programName, null, { openEditor: false });
  await t.s.uploadProgramToClient(clientId, programId);
  await c.s.checkAndPullProgramUpdates();
  return c.s.clientSync.pendingProgramUpdate?.programJson?.program?.name === programName;
}
const slotOf = async (slotId) => (await server.slots()).find((r) => r.id === slotId);
const historyIds = (row) => row?.history_json?.entries?.map((e) => e.id) ?? null;
const trainerSees = async (t, clientId) => {
  await t.s.downloadClientHistory(clientId);
  return (t.s.clientLogs[clientId] ?? []).map((e) => e.id).sort();
};
async function trainerAndClient() {
  const t = await phone('entrenador');
  const c = await phone('cliente');
  await t.s.createTrainerCodeAccount();
  const { clientId, programId } = await newClientWithProgram(t);
  await join(c, codeOf(t, clientId));
  return { t, c, clientId, programId };
}
/** Falla la n-ésima llamada (1 = la próxima) que case con `key`. */
function failNth(key, n) {
  const orig = server._shouldFail.bind(server);
  let seen = 0;
  server._shouldFail = (k, dev) => {
    if (k === key && ++seen === n) { server._shouldFail = orig; return true; }
    return orig(k, dev);
  };
}
/** Retiene la próxima llamada rpc `name` del cliente hasta `dev.release()` (red lenta). */
const gateRpc = (name) => (cfg, dev) => {
  const db = cfg.clientSupabase;
  const real = db.rpc.bind(db);
  db.rpc = async (n, args) => {
    if (n === name && dev.hold) { dev.hold = false; await new Promise((res) => { dev.release = res; }); }
    return real(n, args);
  };
  return cfg;
};

// ═════════════════════════════════════════════════════════════════════════════
// HALLAZGOS
// ═════════════════════════════════════════════════════════════════════════════

describe('S1 de Google a código', () => {
  it('S1 arreglado (E49): con cuenta de Google crear un código rechaza y no mueve los huecos (regla R-D1: solo se cambia hacia una forma mejor)', async () => {
    const t = await phone('entrenador');
    const c = await phone('cliente');
    await t.s.enterTrainerAccount(google('g1'));
    const { clientId } = await newClientWithProgram(t);
    await join(c, codeOf(t, clientId));
    const slotId = t.s.clients[clientId].slotId;
    const userId = t.s.trainerSync.userId;
    await expect(t.s.createTrainerCodeAccount()).rejects.toMatchObject({ code: 'ACCOUNT_EXISTS' });
    expect(t.s.trainerSync.mode).toBe('google');
    expect(t.s.trainerSync.userId).toBe(userId);
    expect((await slotOf(slotId)).trainer_id).toBe(userId);
  });
});

describe('S2 borrar la cuenta muere entre las dos llamadas', () => {
  it.each([['code'], ['google']])(
    'S2 arreglado (E56, %s): el usuario entrenador ya se borró en el servidor y pulsar otra vez termina con la parte de cliente; su asiento queda libre (regla R-D4: borrar la cuenta borra sus huecos y su usuario, y sus clientes ven que los desconectaron)',
    async (way) => {
      const x = await phone('mixto');
      const coach = await phone('coach');
      if (way === 'code') await x.s.createTrainerCodeAccount(); else await x.s.enterTrainerAccount(google('x'));
      await coach.s.createTrainerCodeAccount();
      const me = await newClientWithProgram(coach, 'X');
      await join(x, codeOf(coach, me.clientId));
      const seat = coach.s.clients[me.clientId].slotId;
      expect((await slotOf(seat)).client_id).not.toBeNull();
      // La primera llamada llegó (borró al entrenador) y la app murió.
      const raw = createSimClient(x.device, { storageKey: 'sb-trainer' });
      expect((await raw.functions.invoke('delete-account')).data).toEqual({ ok: true });
      const x2 = await restart(x);
      await expect(x2.s.deleteAccount()).resolves.toEqual({ ok: true });
      expect(x2.s.trainerSync.userId).toBeNull();
      expect((await slotOf(seat)).client_id).toBeNull();
    },
  );
  it('S2 arreglado (E56): un 401 con la cuenta de entrenador viva no se salta la parte de entrenador; lanza y la cuenta sigue', async () => {
    const x = await phone('entrenador', { wrap: (cfg) => {
      const fns = cfg.trainerSupabase.functions;
      const real = fns.invoke.bind(fns);
      let first = true;
      fns.invoke = async (name, opts) => {
        if (name === 'delete-account' && first) {
          first = false;
          throw Object.assign(new Error('Edge Function returned a non-2xx status code'), { name: 'FunctionsHttpError', context: { status: 401 } });
        }
        return real(name, opts);
      };
      return cfg;
    } });
    await x.s.createTrainerCodeAccount();
    const userId = x.s.trainerSync.userId;
    await expect(x.s.deleteAccount()).rejects.toMatchObject({ context: { status: 401 } });
    expect(x.s.trainerSync.userId).toBe(userId);
    expect(x.s.trainerSync.mode).toBe('code');
    expect(await x.s.deleteAccount()).toEqual({ ok: true });
  });
});

describe('S3 el móvil del cliente conserva un slotId que el servidor ya liberó', () => {
  it('S3 arreglado (E53): cambiar A → B falla al bajar el asiento (tras ocuparlo); el siguiente pull adopta B como cambio de entrenador y nada de A llega a B (regla R-B1/R-C7: un asiento, y un corte se arregla solo)', async () => {
    const a = await phone('A');
    const b = await phone('B');
    const c = await phone('cliente');
    await a.s.createTrainerCodeAccount();
    await b.s.createTrainerCodeAccount();
    const ca = await newClientWithProgram(a, 'Ana', 'De A');
    const cb = await newClientWithProgram(b, 'Ana', 'De B');
    await join(c, codeOf(a, ca.clientId));
    await trainOnce(c, 'de-A');
    failNth('from:trainer_clients', 1);
    await expect(c.s.linkToTrainer(codeOf(b, cb.clientId))).rejects.toBeTruthy();
    expect(c.s.clientSync.slotId).toBe(a.s.clients[ca.clientId].slotId);    // cree seguir en A
    expect((await slotOf(c.s.clientSync.slotId)).client_id).toBeNull();          // pero A ya está libre
    await c.s.checkAndPullProgramUpdates();
    expect(c.s.clientSync.lostAt).toBeFalsy();
    expect(c.s.clientSync.slotId).toBe(b.s.clients[cb.clientId].slotId);
    expect(c.s.clientSync.pendingProgramUpdate).toBeFalsy();
    expect(c.s.clientSync.trainerProgramIds.map((id) => c.s.programs[id].name)).toEqual(['De B']);
    await c.s.uploadHistoryToTrainer();
    expect(historyIds(await slotOf(b.s.clients[cb.clientId].slotId)) ?? []).not.toContain('de-A');
  });
  it('S3 arreglado (E53): con el mismo Google en dos móviles, uno cambia de entrenador; el otro adopta el asiento nuevo y no le sube sesiones del viejo (regla R-B1: un cliente, un asiento)', async () => {
    const a = await phone('A');
    const b = await phone('B');
    await a.s.createTrainerCodeAccount();
    await b.s.createTrainerCodeAccount();
    const ca = await newClientWithProgram(a, 'Ana', 'Prog A');
    const cb = await newClientWithProgram(b, 'Ana', 'Prog B');
    const c1 = await phone('movil1');
    await join(c1, codeOf(a, ca.clientId));
    await c1.s.linkGoogleForClient(google('gC'));
    const c2 = await phone('movil2');
    const found = await c2.s.validateGoogleClient(google('gC'));
    await c2.s.confirmGoogleReconnect({ googleUserId: found.userId, provider: 'google', mergeHistory: true });
    await join(c1, codeOf(b, cb.clientId));                       // móvil 1 pasa a B
    const aEntry = entry(c2, 'a-session');                        // entrenado con el programa de A
    await c2.s.checkAndPullProgramUpdates();
    expect(c2.s.clientSync.slotId).toBe(b.s.clients[cb.clientId].slotId);   // móvil 2 pasa a B
    c2.store.setState((s) => ({ workoutLog: [...s.workoutLog, aEntry] }));
    await c2.s.uploadHistoryToTrainer();
    expect(historyIds(await slotOf(b.s.clients[cb.clientId].slotId)) ?? []).not.toContain('a-session');
  });
  it('S3 arreglado (E53): con el mismo Google en dos móviles, un entreno guardado sin red antes de comprobar el asiento no se sube al entrenador nuevo (regla R-B1)', async () => {
    const a = await phone('A');
    const b = await phone('B');
    await a.s.createTrainerCodeAccount();
    await b.s.createTrainerCodeAccount();
    const ca = await newClientWithProgram(a, 'Ana', 'Prog A');
    const cb = await newClientWithProgram(b, 'Ana', 'Prog B');
    const c1 = await phone('movil1');
    await join(c1, codeOf(a, ca.clientId));
    await c1.s.linkGoogleForClient(google('gD'));
    const c2 = await phone('movil2');
    const found = await c2.s.validateGoogleClient(google('gD'));
    await c2.s.confirmGoogleReconnect({ googleUserId: found.userId, provider: 'google', mergeHistory: true });
    await join(c1, codeOf(b, cb.clientId));                       // móvil 1 pasa a B
    c2.store.setState((s) => ({                                   // móvil 2 guarda un entreno de A sin red
      workoutLog: [...s.workoutLog, entry(c2, 'a-offline')],
      clientSync: { ...s.clientSync, uploadDue: true },
    }));
    await c2.s.checkAndPullProgramUpdates();
    expect(c2.s.clientSync.slotId).toBe(b.s.clients[cb.clientId].slotId);
    await new Promise((r) => setTimeout(r, 50));
    expect(historyIds(await slotOf(b.s.clients[cb.clientId].slotId)) ?? []).not.toContain('a-offline');
  });
});

describe('S4 vincular Google del cliente cortado en setSession', () => {
  it('S4 arreglado (E54): la app marca «perdido» antes del reintento, pero vincular otra vez lo quita y vuelve a subir (regla R-C7: se sale solo al reintentar; R-B3)', async () => {
    const t = await phone('entrenador');
    let c = await phone('cliente');
    await t.s.createTrainerCodeAccount();
    const { clientId } = await newClientWithProgram(t);
    await join(c, codeOf(t, clientId));
    failNth('auth:setSession', 1);
    await expect(c.s.linkGoogleForClient(google('cli'))).rejects.toBeTruthy();
    c = await restart(c);
    await c.s.checkAndPullProgramUpdates();
    expect(c.s.clientSync.lostAt).toBeTruthy();
    // El código ya no le vale (asiento bloqueado por su Google)
    await expect(c.s.linkToTrainer(c.s.clientSync.clientCode)).rejects.toMatchObject({ code: 'SEAT_LOCKED' });
    await c.s.linkGoogleForClient(google('cli'));                 // reintento
    expect(c.s.clientSync.googleLinked).toBe(true);
    expect(c.s.clientSync.lostAt).toBeNull();
    await trainOnce(c, 's1');
    expect(c.s.clientSync.lastSyncedAt).not.toBeNull();           // sube
    expect(historyIds(await slotOf(c.s.clientSync.slotId))).toEqual(['s1']);
  });
});

describe('S5 desconectarse sin red', () => {
  it('S5 cambia de regla (E52): desconectarse se hace en el móvil al momento y el servidor se entera en cuanto hay red (regla R-B6: desconectarse deja el hueco libre y el entrenador lo ve libre; R-C1)', async () => {
    const { t, c, clientId } = await trainerAndClient();
    const slotId = c.s.clientSync.slotId;
    c.device.offline = true;
    await expect(c.s.unlinkFromTrainer()).resolves.toEqual({ unsent: 0, offline: true });
    expect(c.s.clientSync).toMatchObject({ slotId: null, releaseDue: slotId });   // desconectado aquí, con el aviso guardado
    c.device.offline = false;
    await t.s.refreshTrainerSlots();
    expect((await slotOf(slotId)).client_id).not.toBeNull();                        // el servidor aún no lo sabe
    expect(t.s.clients[clientId].seated).toBe(true);

    await c.s.checkAndPullProgramUpdates();                                         // vuelve la red: el reintento
    expect(c.s.clientSync.releaseDue).toBeNull();
    await t.s.refreshTrainerSlots();
    expect((await slotOf(slotId)).client_id).toBeNull();
    expect(t.s.clients[clientId].seated).toBe(false);
  });

  it('E52: con el reintento todavía sin red, el aviso se queda guardado para la próxima', async () => {
    const { c } = await trainerAndClient();
    const slotId = c.s.clientSync.slotId;
    c.device.offline = true;
    await c.s.unlinkFromTrainer();
    await c.s.checkAndPullProgramUpdates();
    expect(c.s.clientSync.releaseDue).toBe(slotId);
    c.device.offline = false;
    await c.s.checkAndPullProgramUpdates();
    expect(c.s.clientSync.releaseDue).toBeNull();
    expect((await slotOf(slotId)).client_id).toBeNull();
  });

  it('E52: si antes del reintento entra con otro código, no queda nada por soltar y el asiento nuevo no se toca', async () => {
    const { c } = await trainerAndClient();
    const old = c.s.clientSync.slotId;
    const t2 = await phone('entrenador 2');
    await t2.s.createTrainerCodeAccount();
    const other = await newClientWithProgram(t2, 'Berta');
    c.device.offline = true;
    await c.s.unlinkFromTrainer();
    c.device.offline = false;
    await join(c, codeOf(t2, other.clientId));
    const slotB = t2.s.clients[other.clientId].slotId;
    expect(c.s.clientSync).toMatchObject({ slotId: slotB, releaseDue: null });
    await c.s.checkAndPullProgramUpdates();
    expect((await slotOf(slotB)).client_id).toBe(c.s.clientSync.supabaseUserId);
    expect((await slotOf(old)).client_id).toBeNull();
  });
});

describe('E52 entrar en un asiento espera a que acabe de soltarse el anterior', () => {
  it('E52: desconexión sin red; el reintento queda retenido y se vuelve a entrar en el MISMO hueco → al soltar el retén, el hueco sigue ocupado y la app conectada', async () => {
    const { t, c: c0, clientId } = await trainerAndClient();
    const c = await phone('cliente', { device: c0.device, from: c0, wrap: gateRpc('release_client_slot') });
    const slotId = c.s.clientSync.slotId;
    c.device.offline = true;
    await c.s.unlinkFromTrainer();
    c.device.offline = false;
    expect(c.s.clientSync.releaseDue).toBe(slotId);

    c.device.hold = true;
    const pull = c.s.checkAndPullProgramUpdates();                      // al volver a primer plano: suelta, retenido en la red
    await new Promise((r) => setTimeout(r, 50));
    const joining = join(c, codeOf(t, clientId));                       // y a la vez entra de nuevo con el mismo código
    await new Promise((r) => setTimeout(r, 50));
    c.device.release();
    await pull; await joining;

    expect(c.s.clientSync).toMatchObject({ slotId, releaseDue: null });
    expect((await slotOf(slotId)).client_id).toBe(c.s.clientSync.supabaseUserId);
  });

  it('E52: un error que no es de red ni SLOT_CHANGED (un 5xx) tampoco vacía la cola', async () => {
    let wrapped;
    const failing = (cfg) => {
      wrapped = cfg;
      const real = cfg.clientSupabase.rpc.bind(cfg.clientSupabase);
      cfg.clientSupabase.rpc = async (n, args) => (n === 'release_client_slot' && cfg.fail ? { data: null, error: { message: 'internal error 500' } } : real(n, args));
      return cfg;
    };
    const { c: c0 } = await trainerAndClient();
    const c = await phone('cliente', { device: c0.device, from: c0, wrap: failing });
    const slotId = c.s.clientSync.slotId;
    c.device.offline = true;
    await c.s.unlinkFromTrainer();
    c.device.offline = false;
    wrapped.fail = true;
    await c.s.checkAndPullProgramUpdates();
    expect(c.s.clientSync.releaseDue).toBe(slotId);
  });
});

describe('E66 desconectarse suelta solo el asiento que el móvil cree tener', () => {
  it('E66: mismo Google en dos móviles; el 2 entra en B y el 1, que cree seguir en A, se desconecta → el asiento B no se suelta y el 1 lo adopta', async () => {
    const a = await phone('entrenador A');
    const b = await phone('entrenador B');
    await a.s.createTrainerCodeAccount();
    await b.s.createTrainerCodeAccount();
    const ca = await newClientWithProgram(a, 'Ana');
    const cb = await newClientWithProgram(b, 'Berta');
    const c1 = await phone('cliente 1');
    await join(c1, codeOf(a, ca.clientId));
    await c1.s.linkGoogleForClient(google('gC'));
    const c2 = await phone('cliente 2');
    const found = await c2.s.validateGoogleClient(google('gC'));
    await c2.s.confirmGoogleReconnect({ googleUserId: found.userId, provider: 'google', mergeHistory: false });
    await join(c2, codeOf(b, cb.clientId));                                    // el 2 pasa a B
    const slotA = a.s.clients[ca.clientId].slotId;
    const slotB = b.s.clients[cb.clientId].slotId;
    expect(c1.s.clientSync.slotId).toBe(slotA);                                // el 1 aún cree estar en A
    expect((await slotOf(slotB)).client_id).toBe(found.userId);

    await expect(c1.s.unlinkFromTrainer()).resolves.toMatchObject({ changed: true });
    expect((await slotOf(slotB)).client_id).toBe(found.userId);                // B sigue ocupado
    expect(c1.s.clientSync).toMatchObject({ slotId: slotB, releaseDue: null });
  });
});

describe('S6 una subida pendiente no se tira al dejar el asiento', () => {
  it('S6 arreglado (E51): desconectarse con una sesión sin subir la sube antes de soltar el asiento (regla R-C4: el entrenador recibe todas las sesiones subidas; R-C1)', async () => {
    const { t, c, clientId } = await trainerAndClient();
    await trainOnce(c, 's1');
    c.device.offline = true;
    await trainOnce(c, 's2');
    expect(c.s.clientSync.pendingUpload).toBe(true);
    c.device.offline = false;
    await expect(c.s.unlinkFromTrainer()).resolves.toEqual({ unsent: 0, offline: false });
    expect(c.s.clientSync.slotId).toBeNull();
    expect(historyIds(await slotOf(t.s.clients[clientId].slotId)).sort()).toEqual(['s1', 's2']);
  });
  it('S6 arreglado (E51): si no puede subir, no desconecta y dice cuántos entrenos no llegan; «igualmente» suelta el asiento', async () => {
    const { t, c, clientId } = await trainerAndClient();
    await trainOnce(c, 's1');
    c.device.offline = true;
    await trainOnce(c, 's2');
    c.device.offline = false;
    failNth('rpc:client_upload_history', 1);
    await expect(c.s.unlinkFromTrainer()).resolves.toEqual({ unsent: 1 });
    expect(c.s.clientSync.slotId).not.toBeNull();
    await expect(c.s.unlinkFromTrainer({ force: true })).resolves.toEqual({ unsent: 0, offline: false });
    expect(c.s.clientSync.slotId).toBeNull();
    expect(c.s.workoutLog.map((e) => e.id)).toContain('s2');                   // sigue en el log local
    expect(historyIds(await slotOf(t.s.clients[clientId].slotId))).toEqual(['s1']);
  });
  it('S6 arreglado (E51): cambiar de entrenador con una sesión sin subir la sube antes al asiento actual; B no recibe nada de A (regla R-C4)', async () => {
    const a = await phone('A');
    const b = await phone('B');
    const c = await phone('cliente');
    await a.s.createTrainerCodeAccount();
    await b.s.createTrainerCodeAccount();
    const ca = await newClientWithProgram(a);
    const cb = await newClientWithProgram(b);
    await join(c, codeOf(a, ca.clientId));
    c.device.offline = true;
    await trainOnce(c, 'pend');
    c.device.offline = false;
    expect(c.s.clientSync.pendingUpload).toBe(true);
    await join(c, codeOf(b, cb.clientId));
    expect(c.s.clientSync.pendingUpload).toBe(false);
    expect(historyIds(await slotOf(a.s.clients[ca.clientId].slotId))).toEqual(['pend']);
    expect(historyIds(await slotOf(b.s.clients[cb.clientId].slotId))).toBeNull();
  });
  it('S6 arreglado (E51): si la subida a A falla, cambiar a B no se bloquea y lo entrenado sigue en el log local', async () => {
    const a = await phone('A');
    const b = await phone('B');
    const c = await phone('cliente');
    await a.s.createTrainerCodeAccount();
    await b.s.createTrainerCodeAccount();
    const ca = await newClientWithProgram(a);
    const cb = await newClientWithProgram(b);
    await join(c, codeOf(a, ca.clientId));
    c.device.offline = true;
    await trainOnce(c, 'pend');
    c.device.offline = false;
    failNth('rpc:client_upload_history', 1);
    await join(c, codeOf(b, cb.clientId));
    expect(c.s.clientSync.slotId).toBe(b.s.clients[cb.clientId].slotId);
    expect(c.s.workoutLog.map((e) => e.id)).toContain('pend');
    expect(historyIds(await slotOf(b.s.clients[cb.clientId].slotId))).toBeNull();
  });
  it('S6 arreglado (E51): volver a entrar con el código del mismo entrenador sube lo pendiente (regla R-C4)', async () => {
    const { t, c, clientId } = await trainerAndClient();
    c.device.offline = true;
    await trainOnce(c, 's2');
    c.device.offline = false;
    expect(c.s.clientSync.pendingUpload).toBe(true);
    await c.s.linkToTrainer(codeOf(t, clientId));
    expect(c.s.clientSync.pendingUpload).toBe(false);
    expect(historyIds(await slotOf(t.s.clients[clientId].slotId))).toEqual(['s2']);
  });
  it('S6 arreglado (E51): si la subida previa falla, al reentrar en el mismo asiento se sube tras adoptarlo', async () => {
    const { t, c, clientId } = await trainerAndClient();
    c.device.offline = true;
    await trainOnce(c, 's2');
    c.device.offline = false;
    failNth('rpc:client_upload_history', 1);
    await c.s.linkToTrainer(codeOf(t, clientId));
    expect(c.s.clientSync.pendingUpload).toBe(false);
    expect(historyIds(await slotOf(t.s.clients[clientId].slotId))).toEqual(['s2']);
  });
});

describe('S7 la app muere en la espera de 2 s antes de subir', () => {
  it('S7 arreglado (E51): el entreno marca la subida como debida al guardarse; al abrir, el reintento de siempre lo sube (regla R-C2: una sesión entrenada llega al entrenador)', async () => {
    const { t, c, clientId } = await trainerAndClient();
    logSession(c, 'muerta');
    expect(c.s.clientSync.uploadDue).toBe(true);
    expect(c.s.clientSync.pendingUpload).toBe(false);          // el aviso de error no se enciende
    const c2 = await phone('cliente', { device: c.device, state: plain(c.store.getState()) });
    await c2.s.checkAndPullProgramUpdates();
    await vi.waitFor(async () => expect(await trainerSees(t, clientId)).toContain('muerta'));
    expect(c2.s.clientSync.uploadDue).toBe(false);
  });
});

describe('S8-S9 «enviado» sin que el servidor lo confirme (carreras)', () => {
  it('S8 arreglado (E55): una prescripción cambiada mientras se envían las anteriores sigue en local y sin enviar (regla R-C1: nada se da por enviado sin confirmar)', async () => {
    const { t, clientId, programId } = await trainerAndClient();
    const tpl = t.s.programs[programId].stages[0].days[0].sessionTemplateId;
    t.s.setOverrideTarget(clientId, tpl, 'ex1', { rows: [{ kg: 50 }] });
    const sending = t.s.sendOverrides(clientId);
    t.s.setOverrideTarget(clientId, tpl, 'ex2', { rows: [{ kg: 80 }] });
    expect(t.s.clients[clientId].nextOverrides[tpl].queue[0].exercises.ex2).toBeDefined();   // montaje: la segunda edición entró
    await sending;
    expect(t.s.clients[clientId].nextOverrides[tpl].queue[0].exercises.ex2).toBeDefined();
    expect(t.s.clients[clientId].overridesDirty).toBe(true);
  });
  it('S9 arreglado (E55): un cambio del programa hecho mientras viaja la subida sigue pendiente de enviar (regla R-C1)', async () => {
    const t = await phone('entrenador');
    await t.s.createTrainerCodeAccount();
    const { clientId, programId } = await newClientWithProgram(t);
    t.store.setState((s) => ({ clients: { ...s.clients, [clientId]: { ...s.clients[clientId], activeProgramId: programId } } }));
    // El cambio entra justo cuando la petición sale (carga ya construida).
    const orig = server._shouldFail.bind(server);
    server._shouldFail = (k, dev) => {
      if (k === 'rpc:trainer_upload_program') {
        server._shouldFail = orig;
        t.store.setState((s) => ({ programs: { ...s.programs, [programId]: { ...s.programs[programId], name: 'Cambiado' } } }));
        t.s.markProgramDirtyForClients(programId);
      }
      return orig(k, dev);
    };
    await t.s.uploadProgramToClient(clientId, programId);
    expect(t.s.programs[programId].name).toBe('Cambiado');          // montaje: el cambio local existe
    expect((await slotOf(t.s.clients[clientId].slotId)).program_json.program.name).not.toBe('Cambiado');
    expect(t.s.clients[clientId].programDirty).toBe(true);
  });
});

describe('S10-S13 el historial del hueco y el del móvil se pisan', () => {
  it('S10 arreglado (E58): dos móviles con el mismo Google; el 1 edita el RPE de s1 y el 2 sube su copia vieja → el servidor conserva la edición (regla R-C3: gana la última edición; R-C2)', async () => {
    const { c: c1 } = await trainerAndClient();
    await c1.s.linkGoogleForClient(google('cli'));
    await trainOnce(c1, 's1');
    const c2 = await phone('cliente 2');
    const found = await c2.s.validateGoogleClient(google('cli'));
    await c2.s.confirmGoogleReconnect({ googleUserId: found.userId, provider: 'google', mergeHistory: true });
    expect(c2.s.workoutLog.map((e) => e.id)).toContain('s1');
    c1.s.setSessionFeedback('s1', { sessionRpe: 9 });
    await c1.s.uploadHistoryToTrainer();
    const slotId = c1.s.clientSync.slotId;
    expect((await slotOf(slotId)).history_json.entries[0].sessionRpe).toBe(9);
    await trainOnce(c2, 's2');
    expect((await slotOf(slotId)).history_json.entries.find((e) => e.id === 's1').sessionRpe).toBe(9);
  });
  it('S11 arreglado (E58): dos subidas del mismo móvil llegan en orden inverso; la vieja no pisa a la nueva y se conserva el RPE (regla R-C3: conmutativa e idempotente; R-C2)', async () => {
    const { c: c0 } = await trainerAndClient();
    const c = await phone('cliente', { device: c0.device, from: c0, wrap: gateRpc('client_upload_history') });
    await trainOnce(c, 's1');
    c.device.hold = true;
    const old = c.s.uploadHistoryToTrainer();                       // v1 (sin RPE) retenida
    await new Promise((r) => setTimeout(r, 50));
    c.s.setSessionFeedback('s1', { sessionRpe: 9 });
    await c.s.uploadHistoryToTrainer();                             // v2 llega
    expect((await slotOf(c.s.clientSync.slotId)).history_json.entries[0].sessionRpe).toBe(9);
    c.device.release(); await old;                                  // v1 llega después
    expect((await slotOf(c.s.clientSync.slotId)).history_json.entries[0].sessionRpe).toBe(9);
  });
  it('S12 arreglado (E59): lo que el entrenador borra de un cliente con app no vuelve en la siguiente descarga (regla R-C3: lo borrado no vuelve; R-C4)', async () => {
    const { t, c, clientId } = await trainerAndClient();
    await trainOnce(c, 's1');
    expect(await trainerSees(t, clientId)).toEqual(['s1']);
    t.s.deleteClientLogEntry(clientId, 's1');
    expect(t.s.clientLogs[clientId]).toHaveLength(0);
    expect(await trainerSees(t, clientId)).toEqual([]);             // el cliente aún lo tiene en el hueco
    c.s.deleteLogEntry('s1');                                       // y el cliente también lo borra
    await c.s.uploadHistoryToTrainer();
    expect(await trainerSees(t, clientId)).toEqual([]);
    expect(t.s.clients[clientId].remoteSessionsCount).toBe(0);
  });
  it('S13 arreglado (E59): el cliente borra s1, reinstala y fusiona → s1 no vuelve a su historial (regla R-C3: lo borrado no vuelve)', async () => {
    const { t, clientId, c: c0 } = await trainerAndClient();
    let c = c0;
    await trainOnce(c, 's1');
    await trainOnce(c, 's2');
    c.s.deleteLogEntry('s1');
    await c.s.uploadHistoryToTrainer();
    expect(c.s.workoutLog.map((e) => e.id)).toEqual(['s2']);
    expect((await slotOf(c.s.clientSync.slotId)).sessions_count).toBe(1);
    c = await reinstall(c);
    await c.s.linkToTrainer(codeOf(t, clientId), { mergeHistory: true });
    expect(c.s.workoutLog.map((e) => e.id)).toEqual(['s2']);
  });
});

// La fusión del entrenador en la build publicada (5d5c24e), tal cual: no conoce `deleted`.
function oldMergeClientLog(existing, incoming, { update = false } = {}) {
  const base = existing ?? [];
  const byId = new Map(base.map((e) => [e.id, e]));
  const fresh = [];
  const replaced = new Map();
  for (const e of incoming ?? []) {
    if (!e.id) continue;
    const old = byId.get(e.id);
    if (!old) fresh.push(e);
    else if (update && JSON.stringify(old) !== JSON.stringify(e)) replaced.set(e.id, e);
  }
  if (!fresh.length && !replaced.size) return base;
  return [...base.map((e) => replaced.get(e.id) ?? e), ...fresh].sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));
}

describe('E64/E69 las lápidas van aparte de las entradas', () => {
  it('E64: el cliente borra un entreno; un entrenador con la build publicada descarga y ni pierde su copia ni ve una entrada vacía', async () => {
    const { c, clientId, t } = await trainerAndClient();
    await trainOnce(c, 's1');
    await trainOnce(c, 's2');
    await t.s.downloadClientHistory(clientId);
    const trainerLog = t.s.clientLogs[clientId];
    expect(trainerLog.map((e) => e.id)).toEqual(['s1', 's2']);

    c.s.deleteLogEntry('s1');
    await c.s.uploadHistoryToTrainer();
    const row = await slotOf(c.s.clientSync.slotId);
    expect(row.history_json.entries.map((e) => e.id)).toEqual(['s2']);      // sin lápidas entre las entradas
    expect(row.history_json.deleted).toMatchObject({ s1: expect.any(Number) });
    expect(row.sessions_count).toBe(1);

    const viejo = oldMergeClientLog(trainerLog, row.history_json.entries, { update: true });
    expect(viejo.map((e) => e.id)).toEqual(['s1', 's2']);
    expect(viejo.every((e) => e.exercises)).toBe(true);
    await t.s.downloadClientHistory(clientId);                              // la build nueva: lo mismo, y cuenta 1
    expect(t.s.clientLogs[clientId].map((e) => e.id)).toEqual(['s1', 's2']);
    expect(t.s.clients[clientId].remoteSessionsCount).toBe(1);
  });

  it('E68: borrar un entreno personal (fuera de lo que se envía) no deja lápida ni sube nada; uno enviado sí, y al desconectarse se vacían', async () => {
    const { c } = await trainerAndClient();
    await trainOnce(c, 's1');
    c.store.setState((s) => ({ workoutLog: [...s.workoutLog, { id: 'mio', programId: 'mine', sessionTemplateId: 'mi_plantilla', timestamp: Date.now(), exercises: [] }] }));
    c.s.deleteLogEntry('mio');
    expect(c.s.deletedLogIds).toEqual({});
    c.s.deleteLogEntry('s1');
    expect(Object.keys(c.s.deletedLogIds)).toEqual(['s1']);
    await c.s.uploadHistoryToTrainer();
    expect(Object.keys((await slotOf(c.s.clientSync.slotId)).history_json.deleted)).toEqual(['s1']);

    await c.s.unlinkFromTrainer();
    expect(c.s.deletedLogIds).toEqual({});
  });

  it('E68: lo que borra el entrenador de un cliente va a su propio mapa y no se sube; el del cliente no se mezcla', async () => {
    const { t, c, clientId } = await trainerAndClient();
    await trainOnce(c, 's1');
    await t.s.downloadClientHistory(clientId);
    t.s.deleteClientLogEntry(clientId, 's1');
    expect(t.s.deletedClientLogIds).toMatchObject({ s1: expect.any(Number) });
    expect(t.s.deletedLogIds).toEqual({});
    expect(await trainerSees(t, clientId)).toEqual([]);
  });

  it('E69: la misma subida con un id como entreno y como lápida no lo deja duplicado en el servidor', async () => {
    const { c } = await trainerAndClient();
    await trainOnce(c, 's1');
    const raw = createSimClient(c.device, { storageKey: 'sb-client' });
    const up = (history) => raw.rpc('client_upload_history', { p_history: history, p_sessions: 0, p_slot_id: c.s.clientSync.slotId });
    expect((await up({ entries: [{ id: 'x', updatedAt: 100 }], deleted: { x: 200 }, customExercises: {}, progress: null })).error).toBeNull();
    let h = (await slotOf(c.s.clientSync.slotId)).history_json;
    expect(h.entries.map((e) => e.id)).toEqual(['s1']);
    expect(h.deleted).toMatchObject({ x: 200 });
    expect((await up({ entries: [{ id: 'x', updatedAt: 300 }], deleted: {}, customExercises: {}, progress: null })).error).toBeNull();
    h = (await slotOf(c.s.clientSync.slotId)).history_json;
    expect(h.entries.map((e) => e.id)).toEqual(['s1', 'x']);                // editado después de borrarse: vuelve
    expect(h.deleted.x).toBeUndefined();
  });
});

describe('S14 abrir sin cobertura con el token caducado', () => {
  // Parche: supabase-js real, con el token caducado y sin red, devuelve
  // getSession → {session:null, error:AuthRetryableFetchError}; el sim devuelve
  // la sesión guardada. Lo imitamos en el cliente del móvil mientras
  // `device.offline && device.tokenExpired`.
  const expiredWhenOffline = (cfg, dev) => {
    const real = cfg.clientSupabase.auth.getSession;
    cfg.clientSupabase.auth.getSession = async () => {
      if (dev.offline && dev.tokenExpired) {
        return { data: { session: null }, error: Object.assign(new Error('Failed to fetch'), { name: 'AuthRetryableFetchError', status: 0 }) };
      }
      return real();
    };
    return cfg;
  };
  it('S14 arreglado (E50): abrir sin red tras >1 h no marca lostAt, y con red vuelve a subir (regla R-C1: un fallo de red no cambia el estado de la conexión; R-B3)', async () => {
    const t = await phone('entrenador');
    let c = await phone('cliente', { wrap: expiredWhenOffline });
    await t.s.createTrainerCodeAccount();
    const { clientId } = await newClientWithProgram(t);
    await join(c, codeOf(t, clientId));
    await trainOnce(c, 's1');
    expect(c.s.clientSync.lostAt).toBeFalsy();
    c.device.offline = true; c.device.tokenExpired = true;
    logSession(c, 's2');
    c = await restart(c);
    await c.s.checkAndPullProgramUpdates();
    expect(c.s.clientSync.lostAt).toBeFalsy();
    c.device.offline = false; c.device.tokenExpired = false;
    await c.s.checkAndPullProgramUpdates();
    await c.s.uploadHistoryToTrainer();
    expect(c.s.clientSync.lostAt).toBeFalsy();
    expect(historyIds(await slotOf(c.s.clientSync.slotId))).toContain('s2');
  });
});

describe('S15 vincular Google estando desplazado', () => {
  it('S15 arreglado (E54): vincular falla con NO_SEAT sin soltar el asiento real que su Google tenía en otro entrenador (regla R-B1: un asiento en todo momento; R-C7)', async () => {
    const x = await phone('X');
    const y = await phone('Y');
    await x.s.createTrainerCodeAccount();
    await y.s.createTrainerCodeAccount();
    const cx = await newClientWithProgram(x);
    const cy = await newClientWithProgram(y);
    const c1 = await phone('movil1');
    await join(c1, codeOf(y, cy.clientId));
    await c1.s.linkGoogleForClient(google('gC'));                  // gC en el entrenador Y
    const ySlot = y.s.clients[cy.clientId].slotId;
    expect((await slotOf(ySlot)).client_id).toBe(c1.s.clientSync.supabaseUserId);
    const c2 = await phone('movil2');
    await join(c2, codeOf(x, cx.clientId));                        // anónimo en X
    const intruso = await phone('intruso');
    await join(intruso, codeOf(x, cx.clientId));                   // le quitan el asiento (aún no lo sabe)
    await expect(c2.s.linkGoogleForClient(google('gC'))).rejects.toMatchObject({ code: 'NO_SEAT' });
    expect((await slotOf(ySlot)).client_id).toBe(c1.s.clientSync.supabaseUserId);   // sigue sentado
  });
});

describe('S16 el progreso del espejo sigue al programa personal', () => {
  it('S16 arreglado (E57): con un programa propio activo, el progreso que se sube al entrenador sigue siendo el de su programa (regla R-B7: cada papel con lo suyo)', async () => {
    const { c } = await trainerAndClient();
    await trainOnce(c, 's1');
    const trainerProg = c.s.clientSync.trainerProgramIds[0];
    expect((await slotOf(c.s.clientSync.slotId)).history_json.progress?.programId).toBe(trainerProg);
    c.store.setState((s) => ({
      programs: { ...s.programs, mine: { ...s.programs[trainerProg], id: 'mine', name: 'Mi plan', owner: 'me' } },
      profile: { ...s.profile, activeProgramId: 'mine' },
    }));
    await c.s.uploadHistoryToTrainer();
    expect((await slotOf(c.s.clientSync.slotId)).history_json.progress.programId).toBe(trainerProg);
  });
});

describe('S17 dos móviles del mismo entrenador', () => {
  it('S17 arreglado (E60): borrar un cliente en un móvil lo quita también del otro, sin dejar nada pendiente de borrar (R-B6)', async () => {
    const t1 = await phone('t1');
    await t1.s.createTrainerCodeAccount();
    const code = t1.s.trainerSync.code;
    const { clientId } = await newClientWithProgram(t1);
    const t2 = await phone('t2');
    await t2.s.recoverTrainerAccount(code);
    expect(Object.keys(t2.s.clients)).toHaveLength(1);
    await t1.s.deleteClient(clientId);
    await t2.s.refreshTrainerSlots();
    expect(Object.keys(t2.s.clients)).toHaveLength(0);
    expect(t2.s.trainerSync.deletedSlotIds).toEqual([]);
  });

  it('E60: con la cuenta del entrenador borrada y el otro móvil aún con sesión, el refresco no borra ningún cliente', async () => {
    const t1 = await phone('t1');
    await t1.s.createTrainerCodeAccount();
    const code = t1.s.trainerSync.code;
    const { clientId } = await newClientWithProgram(t1);
    const t2 = await phone('t2');
    await t2.s.recoverTrainerAccount(code);
    expect(Object.keys(t2.s.clients)).toHaveLength(1);

    await server.admin('delete from auth.users where id = $1', [t1.s.trainerSync.userId]);   // cuenta borrada; t2 conserva su JWT
    expect(await server.slots()).toEqual([]);
    const before = server.calls.length;
    await t2.s.refreshTrainerSlots();
    expect(server.calls.slice(before).some((c) => JSON.stringify(c).includes('trainer_deleted_slots'))).toBe(true);   // llegó a preguntar
    expect(Object.keys(t2.s.clients)).toHaveLength(1);
    expect(linkOf(t2.s.clients[Object.keys(t2.s.clients)[0]], t2.s.trainerSync.userId)).toBe('otherAccount');
    expect(clientId).toBeTruthy();
  });

  it('E61: se borra la cuenta X y el otro móvil entra en la cuenta Y → los clientes de X quedan «de otra cuenta», ninguno se borra', async () => {
    const t1 = await phone('t1');
    await t1.s.createTrainerCodeAccount();
    const code = t1.s.trainerSync.code;
    await newClientWithProgram(t1, 'Ana');
    await newClientWithProgram(t1, 'Berta');
    const t2 = await phone('t2');
    await t2.s.recoverTrainerAccount(code);
    expect(Object.keys(t2.s.clients)).toHaveLength(2);

    await server.admin('delete from auth.users where id = $1', [t1.s.trainerSync.userId]);   // la cuenta X ya no existe
    await t2.s.leaveTrainerAccount();
    await t2.s.createTrainerCodeAccount();                                                  // t2 entra en la cuenta Y
    await t2.s.refreshTrainerSlots();
    const clients = Object.values(t2.s.clients);
    expect(clients).toHaveLength(2);
    expect(clients.every((c) => linkOf(c, t2.s.trainerSync.userId) === 'otherAccount')).toBe(true);
  });

  // Un móvil con la versión de antes de C10 cancelaba la invitación BORRANDO el hueco (`kind = 'cancelled'`).
  const oldCancel = async (t, clientId) => {
    const { error } = await createSimClient(t.device, { storageKey: 'sb-trainer' })
      .rpc('trainer_delete_slot', { p_slot_id: t.s.clients[clientId].slotId, p_kind: 'cancelled' });
    expect(error).toBeNull();
  };

  it('E62: cancelar la invitación con la versión de antes en un móvil deja al cliente sin hueco en el otro, con sus datos, y no lo borra', async () => {
    const t1 = await phone('t1');
    await t1.s.createTrainerCodeAccount();
    const code = t1.s.trainerSync.code;
    const clientId = await t1.s.createClient('Ana', { withApp: true });
    t1.s.createProgramForClient(clientId, 2, 'Fuerza', null, { openEditor: false });
    const t2 = await phone('t2');
    await t2.s.recoverTrainerAccount(code);
    const id2 = Object.keys(t2.s.clients)[0];
    t2.s.renameClient(id2, 'Ana Gómez');
    const slotId = t2.s.clients[id2].slotId;
    expect(slotId).toBeTruthy();

    await oldCancel(t1, clientId);
    await t2.s.refreshTrainerSlots();
    expect(Object.keys(t2.s.clients)).toEqual([id2]);
    expect(t2.s.clients[id2]).toMatchObject({ name: 'Ana Gómez', slotId: null, slotOwner: null, code: null, seated: false });
    expect(t2.s.trainerSync.deletedSlotIds).toEqual([]);
    await t1.s.refreshTrainerSlots();
    expect(t1.s.clients[clientId]).toMatchObject({ slotId: null, code: null });   // los dos móviles ven lo mismo
    expect(await server.admin('select kind from public.deleted_slots where slot_id = $1', [slotId])).toEqual([{ kind: 'cancelled' }]);
  });

  it('E62: si el refresco no pudo preguntar (queda «de otra cuenta»), el siguiente aplica la cancelación de la versión de antes y deja de serlo', async () => {
    const t1 = await phone('t1');
    await t1.s.createTrainerCodeAccount();
    const code = t1.s.trainerSync.code;
    const clientId = await t1.s.createClient('Ana', { withApp: true });
    const t2 = await phone('t2');
    await t2.s.recoverTrainerAccount(code);
    const id2 = Object.keys(t2.s.clients)[0];

    await oldCancel(t1, clientId);
    server.failOnce('rpc:trainer_deleted_slots');
    await t2.s.refreshTrainerSlots();
    expect(linkOf(t2.s.clients[id2], t2.s.trainerSync.userId)).toBe('otherAccount');
    await t2.s.refreshTrainerSlots();
    expect(t2.s.clients[id2]).toMatchObject({ slotId: null, slotOwner: null, code: null });
  });

  it('E63: el alta llega pero se pierde la respuesta y un refresco recupera el hueco → es la ficha que lo pidió, no una segunda; borrarla borra el hueco', async () => {
    const t = await phone('entrenador');
    await t.s.createTrainerCodeAccount();
    const a = await t.s.createClient('Ana');                       // ficha sin app
    const lost = await createSimClient(t.device, { storageKey: 'sb-trainer' })
      .rpc('trainer_create_slot', { p_client_name: 'Ana', p_local_id: a });   // la respuesta que no llegó
    expect(lost.error).toBeNull();

    await t.s.refreshTrainerSlots();
    expect(Object.keys(t.s.clients)).toEqual([a]);
    expect(t.s.clients[a]).toMatchObject({ slotId: lost.data[0].slot_id, code: lost.data[0].code });
    // «Pasar a la app» en esa ficha devuelve el mismo hueco, no otro
    const again = await createSimClient(t.device, { storageKey: 'sb-trainer' })
      .rpc('trainer_create_slot', { p_client_name: 'Ana', p_local_id: a });
    expect(again.data).toEqual(lost.data);
    await t.s.deleteClient(a);
    expect(await server.slots()).toEqual([]);
  });

  it('E63: la ficha recupera su hueco aunque estuviera «de otra cuenta», y con programa lo deja por subir', async () => {
    const t = await phone('entrenador');
    await t.s.createTrainerCodeAccount();
    const a = await t.s.createClient('Ana');
    const programId = t.s.createProgramForClient(a, 2, 'Fuerza', null, { openEditor: false });
    t.s.setClientActiveProgram(a, programId);
    t.store.setState((s) => ({ clients: { ...s.clients, [a]: { ...s.clients[a], slotId: 'hueco-de-la-otra-cuenta', slotOwner: null } } }));
    const lost = await createSimClient(t.device, { storageKey: 'sb-trainer' })
      .rpc('trainer_create_slot', { p_client_name: 'Ana', p_local_id: a });

    await t.s.refreshTrainerSlots();
    expect(Object.keys(t.s.clients)).toEqual([a]);
    expect(t.s.clients[a]).toMatchObject({ slotId: lost.data[0].slot_id, activeProgramId: programId, programDirty: true });   // el invitado lo sube solo
    expect(linkOf(t.s.clients[a], t.s.trainerSync.userId)).toBe('invited');
  });

  it('E60: si el hueco se pasó a otra cuenta, el otro móvil lo sigue viendo «de otra cuenta» y no lo borra', async () => {
    const t1 = await phone('t1');
    await t1.s.createTrainerCodeAccount();
    const { clientId } = await newClientWithProgram(t1);
    const slotId = t1.s.clients[clientId].slotId;
    const other = createSimClient(createDevice(server, 'otra cuenta'));
    const { data } = await other.auth.signInWithIdToken({ provider: 'google', token: 'google:dueño' });
    await createSimClient(t1.device, { storageKey: 'sb-trainer' }).rpc('offer_transfer', { p_kind: 'slots', p_to: data.user.id });
    expect((await other.rpc('accept_transfer', { p_kind: 'slots', p_from: t1.s.trainerSync.userId })).data).toBe(1);

    await t1.s.refreshTrainerSlots();
    expect(linkOf(t1.s.clients[clientId], t1.s.trainerSync.userId)).toBe('otherAccount');
    expect((await slotOf(slotId)).trainer_id).toBe(data.user.id);
  });
});

describe('S18 programa nuevo del entrenador con un programa propio activo', () => {
  async function updateTrainerProgram(personalActive) {
    const { t, c, clientId } = await trainerAndClient();
    const tp = c.s.clientSync.trainerProgramIds[0];
    c.s._writeProgress(tp, { currentStageIndex: 0, stageStartedOn: '2026-10-01', stageSessionsDone: 5, stageExtraWeeks: 0, programStartedOn: '2026-10-01' });
    if (personalActive) {
      c.store.setState((s) => ({
        programs: { ...s.programs, mine: { ...s.programs[tp], id: 'mine', name: 'Mi plan', owner: 'me' } },
        profile: { ...s.profile, activeProgramId: 'mine' },
      }));
    }
    const pid = Object.values(t.s.programs).find((p) => p.owner === clientId).id;
    t.store.setState((s) => ({ programs: { ...s.programs, [pid]: { ...s.programs[pid], name: 'Fuerza v2' } } }));
    await t.s.uploadProgramToClient(clientId, pid);
    await c.s.checkAndPullProgramUpdates();
    expect(c.s.clientSync.pendingProgramUpdate).toBeTruthy();
    c.s.applyPendingProgramUpdate();
    const p = c.s.programs[tp];
    return { name: p.name, done: p.stageSessionsDone, started: p.stageStartedOn };
  }
  it('R-C5 cumple: con el programa del entrenador activo, aplicar el nuevo conserva el progreso de etapa', async () => {
    expect(await updateTrainerProgram(false)).toEqual({ name: 'Fuerza v2', done: 5, started: '2026-10-01' });
  });
  it('S18 arreglado (E57): con un programa propio activo, aplicar el programa nuevo del entrenador conserva el progreso del programa del entrenador (regla R-C5: llega sin pisar lo que el cliente ha entrenado)', async () => {
    expect(await updateTrainerProgram(true)).toEqual({ name: 'Fuerza v2', done: 5, started: '2026-10-01' });
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// LO QUE CUMPLE
// ═════════════════════════════════════════════════════════════════════════════

describe('R-C7 / R-D1 cumple: matriz de cortes en los traspasos', () => {
  const cuts = [
    ['auth:signInWithIdToken', 1], ['from:profiles', 1], ['rpc:offer_transfer', 1],
    ['rpc:accept_transfer', 1], ['from:profiles', 2], ['auth:setSession', 1],
  ];
  it.each(cuts.flatMap(([key, n]) => [[key, n, ''], [key, n, ' + muere']]))(
    'R-D1 cumple: entrenador google → apple, falla %s#%i%s: reintentar deja todos los clientes en la cuenta nueva',
    async (key, n, die) => {
      let t = await phone('entrenador');
      const c = await phone('cliente');
      await t.s.enterTrainerAccount(google('g1'));
      const { clientId } = await newClientWithProgram(t);
      await join(c, codeOf(t, clientId));
      failNth(key, n);
      await expect(t.s.enterTrainerAccount({ ...apple('a1'), upgrade: true })).rejects.toBeTruthy();
      expect(t.s.trainerSync.mode).toBe('google');
      if (die) { t = await restart(t); await t.s.refreshTrainerSlots().catch(() => {}); }
      await t.s.enterTrainerAccount({ ...apple('a1'), upgrade: true });
      expect(t.s.trainerSync.mode).toBe('apple');
      expect((await slotOf(t.s.clients[clientId].slotId)).trainer_id).toBe(t.s.trainerSync.userId);
      expect(await programReaches(t, c, clientId, 'ok')).toBe(true);
    },
  );

  it.each([['auth:signInWithIdToken'], ['from:trainer_clients'], ['rpc:offer_transfer'], ['rpc:accept_transfer'], ['auth:setSession']])(
    'R-C7 cumple: vincular Google del cliente, falla %s: reintentar vincula y sube',
    async (key) => {
      const { t, c, clientId } = await trainerAndClient();
      failNth(key, 1);
      await expect(c.s.linkGoogleForClient(google('cli'))).rejects.toBeTruthy();
      expect(c.s.clientSync.googleLinked).toBeFalsy();
      await c.s.linkGoogleForClient(google('cli'));
      expect((await slotOf(t.s.clients[clientId].slotId)).client_id).toBe(c.s.clientSync.supabaseUserId);
      await trainOnce(c);
      expect(c.s.clientSync.lastSyncedAt).toBeTruthy();
    },
  );

  it.each([['rpc:get_slot_by_code'], ['rpc:link_client_to_slot'], ['auth:signInAnonymously']])(
    'R-C7 cumple: entrar con código, falla %s: nada cambia y reintentar entra',
    async (key) => {
      const t = await phone('entrenador');
      const c = await phone('cliente');
      await t.s.createTrainerCodeAccount();
      const { clientId } = await newClientWithProgram(t);
      failNth(key, 1);
      await expect(c.s.linkToTrainer(codeOf(t, clientId))).rejects.toBeTruthy();
      expect(c.s.clientSync.slotId).toBeNull();
      await join(c, codeOf(t, clientId));
      expect(await programReaches(t, c, clientId, 'x')).toBe(true);
    },
  );

  it.each([['auth:setSession'], ['from:trainer_clients']])(
    'R-C7 cumple: reconectar con Google en otro móvil, falla %s: reintentar entra',
    async (key) => {
      const { t, c: c0, clientId } = await trainerAndClient();
      await c0.s.linkGoogleForClient(google('cli'));
      const c = await reinstall(c0);
      let found = await c.s.validateGoogleClient(google('cli'));
      failNth(key, 1);
      await expect(c.s.confirmGoogleReconnect({ googleUserId: found.userId, provider: 'google' })).rejects.toBeTruthy();
      found = await c.s.validateGoogleClient(google('cli'));
      await c.s.confirmGoogleReconnect({ googleUserId: found.userId, provider: 'google' });
      expect(await programReaches(t, c, clientId, 'g')).toBe(true);
    },
  );

  it('R-C7 cumple: cambiar de entrenador A → B con fallo al bajar el asiento; reintentar el código de B lo arregla', async () => {
    const a = await phone('A');
    const b = await phone('B');
    const c = await phone('cliente');
    await a.s.createTrainerCodeAccount();
    await b.s.createTrainerCodeAccount();
    const ca = await newClientWithProgram(a);
    const cb = await newClientWithProgram(b, 'Ana', 'De B');
    await join(c, codeOf(a, ca.clientId));
    failNth('from:trainer_clients', 1);
    await expect(c.s.linkToTrainer(codeOf(b, cb.clientId))).rejects.toBeTruthy();
    await join(c, codeOf(b, cb.clientId));
    expect(c.s.clientSync.slotId).toBe(b.s.clients[cb.clientId].slotId);
    expect(await programReaches(b, c, cb.clientId, 'B2')).toBe(true);
  });
});

describe('R-D4 cumple: borrar la cuenta con la segunda llamada caída', () => {
  it('R-D4 cumple: un fallo de red en la segunda llamada deja reintentar; el cliente queda libre', async () => {
    const x = await phone('mixto');
    const coach = await phone('coach');
    await x.s.createTrainerCodeAccount();
    await coach.s.createTrainerCodeAccount();
    const me = await newClientWithProgram(coach, 'X');
    await join(x, codeOf(coach, me.clientId));
    failNth('fn:delete-account', 2);
    await expect(x.s.deleteAccount()).rejects.toBeTruthy();
    expect(x.s.trainerSync.userId).toBeNull();
    expect(await x.s.deleteAccount()).toEqual({ ok: true });
    expect((await slotOf(coach.s.clients[me.clientId].slotId)).client_id).toBeNull();
  });
});

describe('R-C1 / R-C2 cumple: enviar y subir', () => {
  it.each([
    ['programa', 'rpc:trainer_upload_program', 'programDirty'],
    ['ajustes', 'rpc:trainer_upload_overrides', 'overridesDirty'],
  ])('R-C1 cumple: enviar %s sin red lanza y queda sucio', async (what, key, dirty) => {
    const { t, clientId, programId } = await trainerAndClient();
    const tpl = t.s.programs[programId].stages[0].days[0].sessionTemplateId;
    t.s.setOverrideTarget(clientId, tpl, 'ex1', { rows: [{ kg: 50 }] });
    t.store.setState((s) => ({ clients: { ...s.clients, [clientId]: { ...s.clients[clientId], activeProgramId: programId } } }));
    t.store.setState((s) => ({ programs: { ...s.programs, [programId]: { ...s.programs[programId], name: 'Z' } } }));
    t.s.markProgramDirtyForClients(programId);
    failNth(key, 1);
    await expect(what === 'programa' ? t.s.uploadProgramToClient(clientId, programId) : t.s.sendOverrides(clientId)).rejects.toBeTruthy();
    expect(t.s.clients[clientId][dirty]).toBe(true);
  });

  it('U15-01: sin conexión «Enviar» lanza NETWORK, queda sucio y en cola, y retrySendQueue lo envía al volver', async () => {
    const { t, clientId, programId } = await trainerAndClient();
    t.store.setState((s) => ({ clients: { ...s.clients, [clientId]: { ...s.clients[clientId], activeProgramId: programId } } }));
    t.store.setState((s) => ({ programs: { ...s.programs, [programId]: { ...s.programs[programId], name: 'Z' } } }));
    t.s.markProgramDirtyForClients(programId);
    t.store.setState((s) => ({ clients: { ...s.clients, [clientId]: { ...s.clients[clientId], seated: true } }, ui: { ...s.ui, online: false } }));
    await expect(t.s.uploadProgramToClient(clientId, programId)).rejects.toMatchObject({ code: 'NETWORK' });
    expect(t.s.clients[clientId].programDirty).toBe(true);
    expect(t.s.clients[clientId].sendPending).toEqual({ program: true });
    expect(await t.s.retrySendQueue()).toEqual({ ok: 0, fail: 0 });
    t.store.setState((s) => ({ ui: { ...s.ui, online: true } }));
    expect(await t.s.retrySendQueue()).toEqual({ ok: 1, fail: 0 });
    expect(t.s.clients[clientId].programDirty).toBe(false);
    expect(t.s.clients[clientId].sendPending).toBeUndefined();
  });

  it('U15-01: retrySendQueue a la vez (red + primer plano) sube una sola vez', async () => {
    const { t, clientId, programId } = await trainerAndClient();
    t.store.setState((s) => ({ clients: { ...s.clients, [clientId]: { ...s.clients[clientId], activeProgramId: programId, seated: true, sendPending: { program: true } } } }));
    t.store.setState((s) => ({ programs: { ...s.programs, [programId]: { ...s.programs[programId], name: 'Z' } } }));
    t.s.markProgramDirtyForClients(programId);
    const before = server.calls.length;
    await Promise.all([t.s.retrySendQueue(), t.s.retrySendQueue()]);
    expect(server.calls.slice(before).filter((c) => c.key === 'rpc:trainer_upload_program')).toHaveLength(1);
  });

  it('U15-01: un invitado que se quedó sin enviar sale al volver la conexión', async () => {
    const t = await phone('entrenador');
    await t.s.createTrainerCodeAccount();
    const clientId = await t.s.createClient('Ana', { withApp: true });
    const programId = t.s.createProgramForClient(clientId, 2, 'Fuerza', null, { openEditor: false });
    t.store.setState((s) => ({ ui: { ...s.ui, online: false } }));
    t.s.setClientActiveProgram(clientId, programId);
    await expect(t.s.uploadProgramToClient(clientId, programId)).rejects.toMatchObject({ code: 'NETWORK' });
    expect(t.s.clients[clientId].programDirty).toBe(true);
    t.store.setState((s) => ({ ui: { ...s.ui, online: true } }));
    expect(await t.s.retrySendQueue()).toEqual({ ok: 1, fail: 0 });
    expect(t.s.clients[clientId].programDirty).toBe(false);
  });

  it('R-C1 cumple: descargar sin red lanza, marca error y no toca el historial', async () => {
    const { t, c, clientId } = await trainerAndClient();
    await trainOnce(c, 's1');
    await trainerSees(t, clientId);
    failNth('from:trainer_clients', 1);
    await expect(t.s.downloadClientHistory(clientId)).rejects.toBeTruthy();
    expect(t.s.clients[clientId].syncErrorAt).toBeTruthy();
    expect(t.s.clientLogs[clientId].map((e) => e.id)).toEqual(['s1']);
  });

  it('R-C1 cumple: subir historial con fallo queda pendiente y visible; el pull lo reintenta', async () => {
    const { t, c, clientId } = await trainerAndClient();
    failNth('rpc:client_upload_history', 1);
    await trainOnce(c, 's1');
    expect(c.s.clientSync).toMatchObject({ pendingUpload: true, syncErrorAt: expect.any(String) });
    await c.s.checkAndPullProgramUpdates();
    await new Promise((r) => setTimeout(r, 50));
    expect(c.s.clientSync.pendingUpload).toBe(false);
    expect(await trainerSees(t, clientId)).toEqual(['s1']);
  });

  it('R-C2 cumple: la misma sesión subida dos veces llega una vez', async () => {
    const { t, c, clientId } = await trainerAndClient();
    await trainOnce(c, 's1');
    await c.s.uploadHistoryToTrainer();
    await trainerSees(t, clientId);
    await c.s.uploadHistoryToTrainer();
    expect(await trainerSees(t, clientId)).toEqual(['s1']);
    expect((await slotOf(t.s.clients[clientId].slotId)).sessions_count).toBe(1);
  });
});

describe('R-C5 cumple: programa nuevo del entrenador', () => {
  it('R-C5 cumple: con entrenos hechos queda pendiente con aviso; aplicarlo no toca el historial ni el progreso', async () => {
    const { t, c, clientId, programId } = await trainerAndClient();
    await trainOnce(c, 's1');
    const before = c.s.programs[c.s.clientSync.trainerProgramIds[0]];
    t.store.setState((s) => ({ programs: { ...s.programs, [programId]: { ...s.programs[programId], name: 'Fuerza v2' } } }));
    await t.s.uploadProgramToClient(clientId, programId);
    await c.s.checkAndPullProgramUpdates();
    expect(c.s.clientSync.pendingProgramUpdate).toBeTruthy();
    expect(c.s.programs[before.id].name).toBe('Fuerza');            // no se aplica solo
    c.s.applyPendingProgramUpdate();
    expect(c.s.programs[before.id].name).toBe('Fuerza v2');
    expect(c.s.workoutLog.map((e) => e.id)).toEqual(['s1']);
    expect(c.s.programs[before.id].currentStageIndex ?? 0).toBe(before.currentStageIndex ?? 0);
  });
});
