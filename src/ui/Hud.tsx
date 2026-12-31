import { useEffect, useRef, useState } from 'react';
import { levelFor, xpForLevel } from '../../shared/activities/quests';
import { distance2d } from '../../shared/core/math';
import { formatHour, weatherAt, worldTime } from '../../shared/env/clock';
import { getZone } from '../../shared/world/zones';
import { nextStep } from '../../shared/nav/directions';
import { floorAt } from '../../shared/nav/route';
import { getCampus, isOutdoors } from '../../shared/world/campus';
import type { CampusId } from '../../shared/world/types';
import { getClient } from '../game/client/GameClient';
import { campusPoint, trackedStep } from '../game/client/navigation';
import { weatherOverride } from '../game/scene/Stage';
import { getViewport } from '../game/scene/Viewport';
import { useGameStore, type Panel } from '../state/store';
import { keyName, mainKey, type Action } from '../../shared/core/bindings';
import { Compass } from './Compass';
import { SKY, useTicker } from './moment';
import { PhotoMode } from './Photo';
import { Icon, type IconName } from './icons';
import { Key } from './kit';
import { VoiceButton } from './Voice';
import { MAP, paintCampusMap, paintInteriorMap } from './mapArt';

const open = (panel: Panel): void => {
  const store = useGameStore.getState();
  store.openPanel(store.panel === panel ? null : panel);
};

function IdTag() {
  const { self, progress } = useGameStore();
  if (!self) return null;
  const level = levelFor(progress.xp);
  const from = xpForLevel(level);
  const fraction = (progress.xp - from) / (xpForLevel(level + 1) - from);
  return (
    <button
      type="button"
      className="id-tag"
      onClick={() => open('journal')}
      aria-label={`${self.name}, level ${level}, ${progress.feathers} feathers. Open journal`}
    >
      <span
        className="level-ring"
        style={{ '--fill': `${fraction * 360}deg` } as React.CSSProperties}
      >
        <span>{level}</span>
      </span>
      <span className="id-tag-text">
        <strong>{self.name}</strong>
        <span>
          <Icon name="feather" size={14} /> {progress.feathers}
        </span>
      </span>
    </button>
  );
}

function QuestNote() {
  useTicker(500);
  const { progress, followQuest, waypoint, set } = useGameStore();
  const client = getClient();
  const tracked = trackedStep(progress);
  const target = client?.target();
  let metres: number | null = null;
  let turn: string | null = null;
  if (client && target) {
    const { route, zone, position } = client;
    if (route) {
      metres = route.length;
      turn = nextStep(zone, route.points, route.rise, route.beyond > 0);
    } else {
      const [x, z] = campusPoint({ zone, x: position[0], z: position[2] });
      metres = distance2d(x, z, ...campusPoint(target));
    }
  }
  return (
    <div className="quest-note-stack">
      {tracked && (
        <button
          type="button"
          className="quest-note"
          onClick={() => open('journal')}
          data-testid="quest-note"
        >
          <span className="quest-note-name">{tracked.name}</span>
          <span className="quest-note-step">
            {tracked.step.text}
            {tracked.goal > 1 && (
              <b>
                {' '}
                {tracked.count}/{tracked.goal}
              </b>
            )}
          </span>
          {turn && !waypoint && followQuest && <span className="quest-note-turn">{turn}</span>}
          {metres !== null && !waypoint && followQuest && (
            <span className="quest-note-distance">{Math.max(1, Math.round(metres))} m</span>
          )}
        </button>
      )}
      {!tracked && !waypoint && Object.keys(progress.quests).length === 0 && (
        <div className="quest-note" data-testid="first-steps">
          <span className="quest-note-name">First day</span>
          <span className="quest-note-step">
            Walk with <Bound action="forward" /> <Bound action="left" /> <Bound action="back" />{' '}
            <Bound action="right" />, drag to look around, and talk to Rowan on the plaza with{' '}
            <Bound action="interact" />.
          </span>
        </div>
      )}
      {waypoint && (
        <div className="quest-note is-pin">
          <span className="quest-note-name">
            <Icon name="pin" size={14} /> Heading to
          </span>
          <span className="quest-note-step">{waypoint.label}</span>
          {turn && (
            <span className="quest-note-turn" data-testid="next-turn">
              {turn}
            </span>
          )}
          {metres !== null && (
            <span className="quest-note-distance">{Math.max(1, Math.round(metres))} m</span>
          )}
          <button
            type="button"
            className="icon-button small"
            aria-label="Clear destination"
            onClick={() => set({ waypoint: null })}
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      )}
    </div>
  );
}

/** The key an action is on right now. */
function Bound({ action }: { action: Action }) {
  const keys = useGameStore((state) => state.settings.keys);
  return <Key>{keyName(mainKey(keys, action))}</Key>;
}

const MINI = 172;
const PX_PER_M = 1.9;

function Minimap() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const node = canvas.current;
    const ctx = node?.getContext('2d');
    if (!node || !ctx) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    node.width = MINI * ratio;
    node.height = MINI * ratio;
    // The paper is painted once around the player and again when they near its edge.
    const sheet = document.createElement('canvas');
    const reach = 130;
    const res = PX_PER_M * ratio;
    sheet.width = sheet.height = Math.round(reach * 2 * res);
    const paper = sheet.getContext('2d');
    let drawn: { id: CampusId; x: number; z: number } | null = null;
    const spread = (id: CampusId, x: number, z: number): void => {
      if (!paper) return;
      if (drawn?.id === id && Math.max(Math.abs(drawn.x - x), Math.abs(drawn.z - z)) < 80) return;
      drawn = { id, x, z };
      paper.setTransform(res, 0, 0, res, (reach - x) * res, (reach - z) * res);
      paintCampusMap(paper, id, PX_PER_M);
    };
    const draw = (): void => {
      const client = getClient();
      if (!client) return;
      const { zone } = client;
      const [x, y, z] = client.position;
      const indoor = !isOutdoors(zone);
      const scale = indoor ? 5.2 : PX_PER_M;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.fillStyle = indoor ? '#d9cfb6' : MAP.ground;
      ctx.fillRect(0, 0, MINI, MINI);
      ctx.save();
      ctx.translate(MINI / 2, MINI / 2);
      ctx.scale(scale, scale);
      ctx.translate(-x, -z);
      if (isOutdoors(zone)) {
        spread(zone, x, z);
        if (drawn) ctx.drawImage(sheet, drawn.x - reach, drawn.z - reach, reach * 2, reach * 2);
      } else paintInteriorMap(ctx, zone, floorAt(zone, y), client.openDoors);
      const { route } = client;
      if (route) {
        ctx.strokeStyle = '#d08a12';
        ctx.lineWidth = 3 / scale;
        ctx.setLineDash([6 / scale, 5 / scale]);
        ctx.beginPath();
        route.points.forEach(([px, pz], i) => (i === 0 ? ctx.moveTo(px, pz) : ctx.lineTo(px, pz)));
        ctx.stroke();
        ctx.setLineDash([]);
      }
      const dot = (px: number, pz: number, color: string, size: number): void => {
        ctx.fillStyle = color;
        ctx.strokeStyle = '#fbf6ea';
        ctx.lineWidth = 1.4 / scale;
        ctx.beginPath();
        ctx.arc(px, pz, size / scale, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      };
      for (const [index, track] of client.vehicles) {
        if (client.kindOf(index) !== 'shuttle' || !track.newest) continue;
        dot(track.newest.x, track.newest.z, '#e3a92c', 5);
      }
      const friends = new Set(useGameStore.getState().friends?.friends.map((friend) => friend.id));
      for (const remote of client.remotes.values()) {
        if (!client.isPresent(remote)) continue;
        const at = remote.motion.sample(client.remoteTime);
        if (at) dot(at.x, at.z, friends.has(remote.info.id) ? '#4c7a45' : '#3f5f95', 4.5);
      }
      const goal = client.route?.goal;
      if (goal) {
        // Far targets stay pinned to the rim so the direction is always readable.
        const dx = goal[0] - x;
        const dz = goal[1] - z;
        const reach = (MINI / 2 - 12) / scale;
        const length = Math.hypot(dx, dz);
        const k = length > reach ? reach / length : 1;
        dot(x + dx * k, z + dz * k, '#e9a72f', 6);
      }
      ctx.translate(x, z);
      ctx.rotate(-client.camera.yaw);
      ctx.fillStyle = 'rgba(35, 42, 69, 0.16)';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, 30 / scale, -Math.PI / 2 - 0.5, -Math.PI / 2 + 0.5);
      ctx.fill();
      ctx.rotate(client.camera.yaw - client.facing);
      ctx.fillStyle = '#d2583f';
      ctx.strokeStyle = '#fbf6ea';
      ctx.lineWidth = 1.6 / scale;
      ctx.beginPath();
      ctx.moveTo(0, -8 / scale);
      ctx.lineTo(5.5 / scale, 6 / scale);
      ctx.lineTo(0, 3 / scale);
      ctx.lineTo(-5.5 / scale, 6 / scale);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };
    draw();
    const timer = window.setInterval(draw, 90);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <button
      type="button"
      className="minimap"
      onClick={() => open('map')}
      aria-label="Open the campus map"
    >
      <canvas ref={canvas} style={{ width: MINI, height: MINI }} />
      <span className="minimap-north">N</span>
    </button>
  );
}

function ClockChip() {
  useTicker(1000);
  const { place, zone, world } = useGameStore();
  const now = getClient()?.now() ?? Date.now();
  const { hour } = worldTime(now);
  const weather = weatherAt(now, weatherOverride.value);
  const night = hour < 6 || hour >= 20;
  const [name, wet] = SKY[weather.kind];
  const icon = wet ?? (night ? 'moon' : 'sun');
  return (
    <div className="clock-chip">
      <span title={name}>
        <Icon name={icon} size={16} />
        <span className="sr-only">{name}, </span>
        <time data-testid="world-time">{formatHour(hour)}</time>
      </span>
      <strong data-testid="place">
        {place ?? (isOutdoors(zone) ? getCampus(zone).name : getZone(zone).name)}
      </strong>
      {world && <span className="clock-world">{world.name}</span>}
    </div>
  );
}

const DOCK: { panel: Panel; icon: IconName; label: string; action: Action }[] = [
  { panel: 'phone', icon: 'phone', label: 'Phone', action: 'phone' },
  { panel: 'map', icon: 'map', label: 'Map', action: 'map' },
  { panel: 'journal', icon: 'journal', label: 'Journal', action: 'journal' },
  { panel: 'backpack', icon: 'backpack', label: 'Backpack', action: 'backpack' },
  { panel: 'social', icon: 'people', label: 'People', action: 'people' },
  { panel: 'emotes', icon: 'smile', label: 'Emotes', action: 'emotes' },
];

function Dock() {
  const { panel, setPhase, notifications, friends, online } = useGameStore();
  const waiting =
    notifications.filter((item) => !item.read).length + (friends?.incoming.length ?? 0);
  return (
    <nav className="dock" aria-label="Game panels">
      {DOCK.map((item) => (
        <button
          key={item.panel}
          type="button"
          aria-label={item.label}
          aria-pressed={panel === item.panel}
          onClick={() =>
            item.panel === 'phone' && panel !== 'phone'
              ? getClient()?.openPhone()
              : open(item.panel)
          }
        >
          <Icon name={item.icon} />
          <span>{item.label}</span>
          <Bound action={item.action} />
          {item.panel === 'social' && online && waiting > 0 && (
            <span className="badge">{waiting}</span>
          )}
        </button>
      ))}
      <button type="button" aria-label="Pause game" onClick={() => setPhase('PAUSED')}>
        <Icon name="menu" />
        <span>Pause</span>
        <Key>Esc</Key>
      </button>
    </nav>
  );
}

function PromptCard() {
  const prompt = useGameStore((state) => state.prompt);
  const seated = useGameStore((state) => state.seated);
  if (!prompt)
    return seated ? (
      <div className="prompt is-quiet">
        <Bound action="forward" />
        <span>Move to stand up</span>
      </div>
    ) : null;
  return (
    <button
      type="button"
      className="prompt"
      onClick={() => getClient()?.interact()}
      data-testid="prompt"
    >
      <Bound action="interact" />
      <span className="prompt-verb">{prompt.verb}</span>
      <span className="prompt-label">{prompt.label}</span>
    </button>
  );
}

/** Speed and controls for a driver, the next stop for a passenger. */
function RideCard() {
  const ride = useGameStore((state) => state.ride);
  if (!ride) return null;
  return (
    <div className="ride-card" data-testid="ride-card">
      {ride.next ? (
        <strong>{ride.next}</strong>
      ) : (
        <strong>
          {ride.mph} <small>mph</small>
        </strong>
      )}
      {ride.driving && (
        <span>
          <Bound action="run" /> faster, <Bound action="jump" /> brake, <Bound action="horn" />{' '}
          {ride.kind === 'bike' || ride.kind === 'scooter' ? 'bell' : 'horn'}
        </span>
      )}
    </div>
  );
}

function Reconnecting() {
  const { connection, retry } = useGameStore();
  if (connection !== 'reconnecting') return null;
  return (
    <div className="reconnecting" role="alert" data-testid="reconnecting">
      <strong>Connection lost</strong>
      <span>
        Finding the campus again{retry && retry.attempt > 1 ? `, try ${retry.attempt}` : ''}. Your
        progress is safe.
      </span>
    </div>
  );
}

/** Covers a change of zone; a change of campus takes long enough to say what is happening. */
function Arrival() {
  const { transitioning, loading, zone } = useGameStore();
  const riding = transitioning && isOutdoors(zone) && loading.fraction < 1;
  return (
    <div className={`fade ${transitioning ? 'is-on' : ''}`} aria-hidden={!riding}>
      {riding && (
        <div className="ride" role="status" data-testid="shuttle-ride">
          <strong>{`On the way to the ${getCampus(zone).name}`}</strong>
          <span>{loading.label}</span>
          <span className="progress">
            <span style={{ transform: `scaleX(${loading.fraction})` }} />
          </span>
        </div>
      )}
    </div>
  );
}

function DebugPanel() {
  useTicker(250);
  const view = getViewport();
  const client = getClient();
  if (!view || !client) return null;
  const { stats, stage } = view;
  const rows: [string, string | number][] = [
    ['fps', stats.fps.toFixed(0)],
    ['frame', `${stats.frameMs.toFixed(1)} ms`],
    ['draws', stats.drawCalls],
    ['tris', stats.triangles.toLocaleString()],
    ['geometries', stats.geometries],
    ['textures', stats.textures],
    ['scale', stats.scale.toFixed(2)],
    ['npcs', stage.stats.npcs],
    ['props', stage.stats.props],
    ['ping', `${client.clock.rtt.toFixed(0)} ms`],
    ['corrections', client.predictor.corrections],
    ['position', client.position.map((value) => value.toFixed(1)).join(' ')],
  ];
  return (
    <dl className="debug" aria-hidden="true">
      {rows.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Developer overlay on F3. The condition is a build-time constant, so releases contain none of it. */
function Debug() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const toggle = (event: KeyboardEvent): void => {
      if (event.code !== 'F3') return;
      event.preventDefault();
      setShown((value) => !value);
    };
    window.addEventListener('keydown', toggle);
    return () => window.removeEventListener('keydown', toggle);
  }, []);
  return shown ? <DebugPanel /> : null;
}

/** How long someone walks before the buttons go, and stands before they return, in milliseconds. */
const WALKING = 2500;
const STANDING = 400;

/** True once the player has been under way for a while. */
function useUnderWay(on: boolean): boolean {
  const [away, setAway] = useState(false);
  useEffect(() => {
    if (!on) return;
    let since = performance.now();
    let last = false;
    const timer = window.setInterval(() => {
      const now = performance.now();
      const moving = (getClient()?.speed ?? 0) > 0.5;
      if (moving !== last) since = now;
      last = moving;
      if (now - since >= (moving ? WALKING : STANDING)) setAway(moving);
    }, 100);
    return () => {
      window.clearInterval(timer);
      setAway(false);
    };
  }, [on]);
  return away;
}

export function Hud() {
  const showMinimap = useGameStore((state) => state.settings.showMinimap);
  const showCompass = useGameStore((state) => state.settings.showCompass);
  const amount = useGameStore((state) => state.settings.hud);
  const scale = useGameStore((state) => state.settings.hudScale);
  const voice = useGameStore((state) => state.voice !== 'off');
  const full = amount === 'full';
  const quiet = useGameStore((state) => state.settings.quietHud);
  const talking = useGameStore((state) => state.dialogue !== null);
  const panel = useGameStore((state) => state.panel);
  const underWay = useUnderWay(quiet && panel === null);
  const online = useGameStore((state) => state.online);
  const photo = useGameStore((state) => state.photo);
  const graphicsReady = useGameStore((state) => state.graphicsReady);
  if (photo) return <PhotoMode />;
  return (
    // Clicking the HUD with a mouse leaves the keyboard with the campus, so walking never stops.
    <div
      className={`hud ${underWay ? 'is-walking' : ''} ${quiet && talking ? 'is-talking' : ''}`}
      data-testid="hud"
      style={{ '--hud-scale': scale } as React.CSSProperties}
      onMouseDown={(event) => event.preventDefault()}
    >
      {full && showCompass && <Compass />}
      {amount !== 'none' && (
        <>
          <div className="hud-top-left">
            {full && <IdTag />}
            <QuestNote />
          </div>
          <div className="hud-top-right">
            {full && showMinimap && <Minimap />}
            <ClockChip />
          </div>
        </>
      )}
      {full && <Dock />}
      <div className="hud-bottom">
        <RideCard />
        <PromptCard />
      </div>
      {online && (full || voice) && <VoiceButton />}
      <Reconnecting />
      <Arrival />
      {!graphicsReady && (
        <div className="reconnecting" role="alert">
          <strong>One moment</strong>
          <span>Redrawing the campus.</span>
        </div>
      )}
      {(import.meta.env.DEV || __TEST_HOOKS__) && <Debug />}
    </div>
  );
}
