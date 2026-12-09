// Pure state reducer. The background worker is the only writer; every UI
// action is a message that runs through here, so behavior is testable in Node.
import { createBubble, pop, toggleSubtask, mergeSynced, uid } from "./model.js";
import { matchBubble } from "./signals.js";
import { DEFAULT_CANVAS_HOST } from "./canvas.js";
import { DEFAULT_MODEL } from "./ai.js";

export function initialState() {
  return {
    bubbles: [],
    settings: { canvasHost: DEFAULT_CANVAS_HOST, aiKey: "", aiModel: DEFAULT_MODEL, morningHour: 8, plEnabled: true },
    meta: { onboarded: false, lastSync: null, sources: {}, log: [] },
  };
}

function find(state, id) {
  return state.bubbles.find((b) => b.id === id);
}

function log(state, msg, now) {
  state.meta.log = [{ at: now, msg }, ...(state.meta.log || [])].slice(0, 30);
}

// Returns { state, events } where events are things worth notifying about.
export function reduce(state, action, now = Date.now()) {
  const events = [];
  switch (action.op) {
    case "add": {
      const b = createBubble(action.fields, now);
      if (action.fields.title) b.userTitle = true;
      state.bubbles.push(b);
      events.push({ type: "added", bubble: b });
      break;
    }
    case "update": {
      const b = find(state, action.id);
      if (b && !b.done) {
        for (const k of ["title", "due", "url", "type", "match"]) if (k in action.fields) b[k] = action.fields[k];
        if ("title" in action.fields) b.userTitle = true;
        b.touchedAt = now;
      }
      break;
    }
    case "pop": {
      const b = find(state, action.id);
      if (b && !b.done) { pop(b, action.by || "you", now); events.push({ type: "popped", bubble: b }); }
      break;
    }
    case "subtask": {
      const b = find(state, action.id);
      if (b) {
        const r = toggleSubtask(b, action.subId, now);
        if (r.popped) events.push({ type: "popped", bubble: b });
      }
      break;
    }
    case "addSubtask": {
      const b = find(state, action.id);
      if (b && !b.done && action.title) {
        b.subtasks.push({ id: uid("s"), title: action.title, difficulty: action.difficulty || "medium", done: false });
        b.touchedAt = now;
      }
      break;
    }
    case "setSubtasks": {
      const b = find(state, action.id);
      if (b && !b.done) {
        const kept = b.subtasks.filter((s) => s.done);
        b.subtasks = kept.concat(action.subtasks.map((s) => ({ id: uid("s"), title: s.title, difficulty: s.difficulty, done: false })));
        b.touchedAt = now;
      }
      break;
    }
    case "remove": {
      state.bubbles = state.bubbles.filter((b) => b.id !== action.id);
      break;
    }
    case "accept": {
      const b = find(state, action.id);
      if (b) { b.suggested = false; b.touchedAt = now; if (!b.subtasks.length) b.subtasks = createBubble({ type: b.type }).subtasks; }
      break;
    }
    case "dismiss": {
      const b = find(state, action.id);
      if (b) { b.dismissed = true; b.done = true; b.doneBy = "dismissed"; b.doneAt = null; }
      break;
    }
    case "synced": {
      const { bubbles, popped } = mergeSynced(state.bubbles, action.items, now);
      state.bubbles = bubbles;
      state.meta.sources[action.source] = { at: now, count: action.items.length, ok: true };
      state.meta.lastSync = now;
      for (const b of popped) events.push({ type: "popped", bubble: b, auto: true });
      break;
    }
    case "syncError": {
      state.meta.sources[action.source] = { at: now, ok: false, error: action.error };
      log(state, `${action.source}: ${action.error}`, now);
      break;
    }
    case "suggest": {
      const exists = state.bubbles.some((b) => b.source === action.item.source && b.sourceId === action.item.sourceId);
      if (!exists) {
        const b = createBubble({ ...action.item, withTemplate: false }, now);
        state.bubbles.push(b);
        events.push({ type: "suggested", bubble: b });
      }
      break;
    }
    case "confirm": {
      // A confirmation email or page. Pop the "submit" step (or the bubble).
      const b = matchBubble(state.bubbles, action.text, action.host);
      if (!b) break;
      const submit = (b.subtasks || []).find((s) => !s.done && /submit|register|sign up|apply/i.test(s.title));
      if (submit) {
        const r = toggleSubtask(b, submit.id, now);
        if (r.popped) events.push({ type: "popped", bubble: b, auto: true });
        else events.push({ type: "subtaskPopped", bubble: b, subtask: submit, auto: true });
      } else {
        pop(b, `${action.from || "page"}-detected`, now);
        events.push({ type: "popped", bubble: b, auto: true });
      }
      break;
    }
    case "settings": {
      Object.assign(state.settings, action.settings);
      break;
    }
    case "onboarded": {
      state.meta.onboarded = true;
      break;
    }
    case "deleteAll": {
      const fresh = initialState();
      state.bubbles = fresh.bubbles;
      state.settings = fresh.settings;
      state.meta = fresh.meta;
      break;
    }
    default:
      throw new Error(`Unknown op ${action.op}`);
  }
  return { state, events };
}
