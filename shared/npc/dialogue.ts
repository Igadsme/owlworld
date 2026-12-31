import { hashString } from '../core/math';
import { termOf, type Term } from '../env/calendar';
import { formatHour, weatherAt, worldTime, type WorldTime } from '../env/clock';
import { nextEvent } from '../env/events';
import type { Place } from '../world/campus';
import {
  askedPlaces,
  greeting,
  type Listener,
  type Moment,
  momentFor,
  sharedClub,
  wayTo,
} from './character';
import { getNpc, type Npc } from './npcs';
import type { NpcPose } from './routine';

export interface DialogueChoice {
  label: string;
  /** Next node, or undefined to end the conversation. */
  next?: string;
  /** Starts a quest when chosen. */
  startQuest?: string;
}

export interface DialogueNode {
  text: string;
  choices: DialogueChoice[];
  /** A place they point out, for the player's map. */
  way?: Place;
}

type Tree = Record<string, DialogueNode>;

const bye = (label = 'See you around.'): DialogueChoice => ({ label });
const back = (label = 'Anything else?'): DialogueChoice => ({ label, next: 'start' });

export const DIALOGUE: Record<string, Tree> = {
  rowan: {
    start: {
      text: 'Hey, new face! I am Rowan, professional pointer-at-of-things. Want the official tour? You do the walking, I do the encouraging.',
      choices: [
        { label: 'Give me the tour.', next: 'tour', startQuest: 'orientation' },
        { label: 'What is there to do here?', next: 'todo' },
        bye('Just looking around.'),
      ],
    },
    tour: {
      text: 'Start with the Campus Green, right behind you to the east. Then read the event board, check in at Carmichael Student Center, and come tell me how it went.',
      choices: [{ label: 'Which way is Carmichael?', next: 'union' }, bye('On it.')],
    },
    union: {
      text: 'North and west from here, about two minutes on foot. Press M for the map, click it, and follow the route.',
      choices: [bye('Got it.')],
    },
    todo: {
      text: 'Classes in Kennesaw Hall, books in Sturgis, a show at the Legacy Gazebo every evening. And there is a whole second campus in Marietta. Your journal keeps track, press J.',
      choices: [
        { label: 'How do I get to Marietta?', next: 'shuttle', startQuest: 'two-campuses' },
        { label: 'My feet hurt already.', next: 'wheels', startQuest: 'getting-around' },
        back(),
        bye(),
      ],
    },
    wheels: {
      text: 'Then stop walking! Two bicycles stand beside the road next to Carmichael, and anyone may borrow them. The campus shuttle stops right there too. Press M to see when the next one comes.',
      choices: [back(), bye('Wheels it is.')],
    },
    shuttle: {
      text: 'The shuttle stops at The Commons, north of here. Hop on and you are there. Engineering, architecture, and a very large globe.',
      choices: [back(), bye('Next stop, Marietta.')],
    },
  },
  nadia: {
    start: {
      text: 'Welcome to Marietta! Smaller campus, more robots. Did you come over on the shuttle?',
      choices: [
        { label: 'What should I see here?', next: 'see' },
        { label: 'How do I get back?', next: 'home' },
        bye('Just arrived.'),
      ],
    },
    see: {
      text: 'The Atrium Building for the labs, Johnson Library if you like quiet, and the pitch past Norton Hall if you do not. Theo runs the show room at Norton.',
      choices: [back(), bye()],
    },
    home: {
      text: 'Same way you came. The stop is up the road at the student center.',
      choices: [back(), bye('Thanks, Nadia.')],
    },
  },
  okafor: {
    start: {
      text: 'Ah, a visitor with time on their hands. My favorite kind. What can I do for you?',
      choices: [
        { label: 'Is there a quiz today?', next: 'quiz', startQuest: 'pop-quiz' },
        { label: 'What do you teach?', next: 'teach' },
        { label: 'Can I sit in on a class?', next: 'class', startQuest: 'first-class' },
        bye('Just saying hello.'),
      ],
    },
    quiz: {
      text: 'There is always a quiz. Any classroom in this building, the lectern at the front. Four questions about campus. Three right answers and you have earned a sticker.',
      choices: [back(), bye('Wish me luck.')],
    },
    class: {
      text: 'You can do better than sit in. Sign up: your phone has the timetable, under Calendar. Pick one you know nothing about. Three visits and it goes on your record.',
      choices: [back(), bye('See you in class.')],
    },
    teach: {
      text: 'Intro to Everything. The syllabus is one line long: "Pay attention." You would be amazed how far that gets people.',
      choices: [back(), bye()],
    },
  },
  lindqvist: {
    start: {
      text: 'Careful, that cable is load-bearing. Are you here to help with the bug?',
      choices: [
        { label: 'What bug?', next: 'bug', startQuest: 'debug-duty' },
        bye('I was never here.'),
      ],
    },
    bug: {
      text: 'The campus bell scheduler keeps ringing at odd times. Log in at any lab computer and repeat the signal pattern to re-sync it. Six steps should do it.',
      choices: [bye('I will take a look.')],
    },
  },
  marisol: {
    start: {
      text: 'Welcome to Sturgis. We have more books than you have years and exactly one rule: be kind to the spines.',
      choices: [
        { label: 'I need to get some studying done.', next: 'study', startQuest: 'quiet-hours' },
        { label: 'Seen anything strange lately?', next: 'strange', startQuest: 'golden-feathers' },
        bye('I will whisper my way out.'),
      ],
    },
    study: {
      text: 'Check out a book here at the desk, find a seat, and settle in for half a minute. Then try a focus session at a study station. It works better than coffee.',
      choices: [back(), bye('Thank you.')],
    },
    strange: {
      text: 'Golden feathers. They turn up all over campus, tucked behind things. Twelve of them, if the old yearbooks are right. Nobody has found them all since 1987.',
      choices: [back(), bye('Until now.')],
    },
  },
  dez: {
    start: {
      text: 'You look hungry. Everybody who walks in here looks hungry. It is a gift I have.',
      choices: [
        { label: 'What is good today?', next: 'menu', startQuest: 'lunch-rush' },
        bye('Just browsing.'),
      ],
    },
    menu: {
      text: 'Pasta, grill, salad, pie. Get a plate, sit down with it like a civilized owl, and actually eat it. Two plates and I put your name on the wall.',
      choices: [bye('Deal.')],
    },
  },
  imani: {
    start: {
      text: 'There you are! Warm-ups started ten minutes ago in spirit.',
      choices: [
        { label: 'Put me through a workout.', next: 'workout', startQuest: 'warm-up' },
        { label: 'I want to play soccer.', next: 'soccer', startQuest: 'top-corner' },
        bye('I pulled something just listening.'),
      ],
    },
    workout: {
      text: 'Check in at the front desk, then hit a treadmill or the climbing wall. Tap with the rhythm, keep your pace in the green. Score sixty or better.',
      choices: [back(), bye('Yes, Coach.')],
    },
    soccer: {
      text: 'The pitch is south of Norton Hall, ball is already out there. Run through it to dribble, sprint through it to shoot. Put one in either net.',
      choices: [back(), bye('Top corner. Got it.')],
    },
  },
  theo: {
    start: {
      text: 'Welcome to Norton! I am Theo, your RA. The thermostat is a suggestion and the lift has opinions.',
      choices: [{ label: 'I just got here.', next: 'move', startQuest: 'move-in' }, bye('Noted.')],
    },
    move: {
      text: 'The show room is just down the hall. Unpack a box, sit on the bed for a second, then come and say hi. That is genuinely the whole trick to college.',
      choices: [bye('Show room. Thanks, Theo.')],
    },
  },
  june: {
    start: {
      text: 'Info desk, lost and found, and unofficial therapist. Which one do you need?',
      choices: [
        { label: 'Can I help with lost and found?', next: 'lost', startQuest: 'lost-and-found' },
        { label: 'What is happening on campus?', next: 'events' },
        bye('None, thanks.'),
      ],
    },
    lost: {
      text: 'You are a saint. Keys by University Hall, headphones by the gazebo, a sketchbook somewhere on the Campus Green. Bring them back here to me.',
      choices: [back(), bye('Consider them found.')],
    },
    events: {
      text: 'Check the event board on the plaza. Show up to one, wave at people, and you will know half the campus by Friday.',
      choices: [
        { label: 'I could use some friends.', next: 'social', startQuest: 'social-butterfly' },
        { label: 'Are there clubs?', next: 'clubs', startQuest: 'join-in' },
        bye(),
      ],
    },
    clubs: {
      text: 'Four good ones. They are on your phone, under Calendar. Join one, then get a picture with some people in it. For the wall. We have a lot of wall.',
      choices: [back(), bye('I will find one.')],
    },
    social: {
      text: 'Easy: wave at three people, sit down next to somebody, and go to one event. Works every time.',
      choices: [bye('Here goes.')],
    },
  },
  priya: {
    start: {
      text: 'Shh, I am finding the chorus. Okay, found it. You coming to Sunset Sessions tonight?',
      choices: [
        { label: 'When is it?', next: 'show', startQuest: 'front-row' },
        bye('Sounds great already.'),
      ],
    },
    show: {
      text: 'Six o clock at the gazebo. Grab a stone seat, stay for a song, and dance if you are brave. I notice who dances.',
      choices: [bye('Save me a tier.')],
    },
  },
  sal: {
    start: {
      text: 'Forty years I have been looking after these trees. That oak there? Planted it as a twig.',
      choices: [
        { label: 'Know any good spots?', next: 'spots', startQuest: 'campus-explorer' },
        { label: 'Need a hand with anything?', next: 'letter', startQuest: 'special-delivery' },
        bye('They look wonderful.'),
      ],
    },
    spots: {
      text: 'Every spot is a good spot if you slow down. Go and stand in forty of them, on both campuses. Then tell me I am wrong.',
      choices: [back(), bye('I will.')],
    },
    letter: {
      text: 'As it happens, this came to the shed by mistake. It is for Professor Okafor over in Kennesaw Hall. Would you walk it across? Do not bend it.',
      choices: [back(), bye('Straight there.')],
    },
  },
  kit: {
    start: {
      text: 'Hi! Textbooks are in the back, joy is in the front. The register takes feathers.',
      choices: [{ label: 'How do I earn feathers?', next: 'earn' }, bye('I will look around.')],
    },
    earn: {
      text: 'Finish things in your journal, turn up at events, find new places. Then come and spend them on a hat like a responsible adult. Walk up to the register to shop.',
      choices: [back(), bye()],
    },
  },
};

const SMALL_TALK: Record<string, string[]> = {
  studying: [
    'I have read this paragraph nine times. It has not improved.',
    'If I highlight everything, that still counts, right?',
  ],
  eating: [
    'The trick is getting here before the pasta runs out.',
    'I came for one thing. This is my third plate.',
  ],
  relaxing: [
    'I have a paper due. That is future me and a problem for them.',
    'This is the best seat on campus and I am not moving.',
  ],
  chatting: [
    'We were just talking about you! No, we were not. Hi, though.',
    'Have you been to the gazebo at sunset yet? You should go.',
  ],
  teaching: [
    'Office hours are whenever you can catch me.',
    'Grading is just reading with consequences.',
  ],
  'in class': [
    'Is this going to be on the test? Everything is always on the test.',
    'I like to sit where I can see the clock.',
  ],
  'taking an exam': [
    'Shh. Question four. I know this one. I knew this one.',
    'If I stare at the clock, does it slow down? Asking for my grade.',
  ],
  graduating: [
    'Is my cap straight? Please say yes, there will be photographs.',
    'I walked past this place on my first day. Now I get to walk across it.',
  ],
  'working out': [
    'Two more sets. I said that four sets ago.',
    'The climbing wall is harder than it looks.',
  ],
  watching: [
    'Best view on campus. Do not tell anyone.',
    'I come for the crowd as much as the show.',
  ],
  working: ['Busy day. Good busy, though.', 'If you see a loose brick, that is on my list.'],
  coding: [
    'It works on my machine. I am bringing them my machine.',
    'I fixed one bug and found three. Net progress?',
  ],
  sleeping: ['Mmf. Five more minutes.', 'Quiet hours, friend.'],
  stretching: [
    'Breathe in. Breathe out. Think about breakfast.',
    'I cannot touch my toes but we are on speaking terms.',
  ],
  performing: ['Any requests? I know four songs.', 'You have a good ear.'],
  queueing: [
    'The line looks long but it moves. Mostly.',
    'I already know what I want. I always change my mind at the counter.',
  ],
  waiting: [
    'The shuttle is coming. The shuttle is always coming.',
    'I could walk. I am not going to.',
  ],
  browsing: ['Do I need another notebook? Yes. Always yes.', 'These hats are dangerously good.'],
};

const TERM_TALK: Partial<Record<Term, string[]>> = {
  exams: [
    'I have slept four hours since Monday. Two of them were in the library.',
    'Three exams down, one to go. Then I sleep until the next season.',
  ],
  graduation: [
    'Four years, and they get the name wrong at the last second. I love it here.',
    'If anybody asks, I am not crying. It is the pollen.',
  ],
  break: [
    'It is so quiet. I heard a squirrel think earlier.',
    'Everybody went home. I have the whole campus and no plans.',
  ],
  summer: [
    'Summer term is the same as the others, except you can always find a seat.',
    'Half of campus is at the beach. The other half is me.',
  ],
};
/** What needs no remark about the time of year. */
const SEASONED = new Set<NpcPose['activity']>(['taking an exam', 'graduating', 'sleeping']);

function smallTalk(npc: Npc, pose: NpcPose, { hour, day }: WorldTime): string {
  const season = TERM_TALK[termOf(day)];
  // Every third thing people say is about the time of the year.
  if (
    season &&
    !SEASONED.has(pose.activity) &&
    hashString(`${npc.id}:${Math.floor(hour)}`) % 3 === 0
  )
    return season[hashString(npc.id) % season.length];
  const lines = SMALL_TALK[pose.activity] ?? SMALL_TALK.chatting;
  return lines[(hashString(npc.id) + Math.floor(hour)) % lines.length];
}

/** Generated conversation for crowd members, grounded in what they are doing right now. */
export function crowdDialogue(npc: Npc, pose: NpcPose, epochMs: number, listener: Listener): Tree {
  const line = smallTalk(npc, pose, worldTime(epochMs));
  const upcoming = nextEvent(epochMs);
  const weather = weatherAt(epochMs);
  const sky =
    weather.snow > 0.3 || weather.cover > 0.5
      ? 'Snow! In Georgia! I have already texted everyone I know.'
      : weather.wind > 0.8
        ? 'Did you hear that thunder? I am staying close to a door.'
        : weather.fog > 0.5
          ? 'I walked past my own building twice in this fog.'
          : weather.rain > 0.4
            ? 'I love the rain. My shoes do not.'
            : weather.cloud > 0.5
              ? 'Looks like it might rain later.'
              : 'Too nice out to be indoors, honestly.';
  const club = sharedClub(npc, listener);
  const friend = npc.friend && getNpc(npc.friend);
  const asked = askedPlaces(listener.zone);
  const doing = pose.motion === 'walk' ? `I am on my way to ${pose.place}.` : line;
  return {
    start: {
      text: `${greeting(npc, listener)} ${doing}`,
      choices: [
        { label: 'What are you up to?', next: 'plan' },
        { label: 'Anything going on today?', next: 'event' },
        { label: 'Can you tell me the way?', next: 'ways' },
        bye('Catch you later.'),
      ],
    },
    plan: {
      text: `I am ${npc.name}, ${npc.title}. ${
        pose.motion === 'walk'
          ? `Heading over to ${pose.place}. You could come along.`
          : `Hanging out at ${pose.place} for a while. ${sky}`
      }${friend ? ` ${friend.name} is usually not far away.` : ''}${club ? ` See you at the next ${club} meeting?` : ''}`,
      choices: [{ label: 'Anything going on today?', next: 'event' }, bye('Nice to meet you.')],
    },
    event: {
      text: `${upcoming.event.name} starts at ${formatHour(upcoming.event.start)}, over at ${upcoming.event.place}. ${upcoming.event.blurb}`,
      choices: [bye('Maybe I will see you there.')],
    },
    ways: {
      text: 'Sure. Where to?',
      choices: [
        ...asked.map(({ name }, i) => ({ label: name, next: `way-${i}` })),
        bye('Never mind.'),
      ],
    },
    ...Object.fromEntries(
      asked.map((place, i) => [
        `way-${i}`,
        { text: wayTo(place, listener), way: place, choices: [bye('Thank you!')] },
      ]),
    ),
  };
}

export function dialogueNode(
  npc: Npc,
  pose: NpcPose,
  epochMs: number,
  nodeId: string,
  listener: Listener,
): DialogueNode | undefined {
  const tree = npc.dialogue ? DIALOGUE[npc.dialogue] : crowdDialogue(npc, pose, epochMs, listener);
  return Object.hasOwn(tree, nodeId) ? tree[nodeId] : undefined;
}

/** What the crowd says first, for a server that can have it written afresh. */
export function openingMoment(npc: Npc, pose: NpcPose, epochMs: number): Moment | null {
  if (npc.dialogue) return null;
  const time = worldTime(epochMs);
  const { hour } = time;
  return momentFor(npc, pose, hour, weatherAt(epochMs).kind, smallTalk(npc, pose, time));
}
