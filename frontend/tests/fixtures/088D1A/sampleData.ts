import type { AvatarAppearance } from '@nexus/contracts';
import type { HallTable } from '../../../src/features/hall-integration/view';

export const FIXTURE_LOOK: AvatarAppearance = {
  skin: 1,
  face: 'A',
  body: 'Regular',
  hair: 'Tousled',
  hairColor: 'hair_black',
  top: 'Sweater',
  topColor: 'rust',
  bottom: 'Trousers',
  bottomColor: 'charcoal',
  acc: ['Headphones', 'Backpack'],
  shoes: 'shoe_green',
  packColor: 'pack',
  hatColor: 'beanie',
};

export const FIXTURE_TABLES: HallTable[] = [
  {
    roomId: '11111111-1111-4111-8111-111111111111',
    title: 'Algorithms Practice',
    topic: 'Algorithms',
    description: 'Graphs, trees, and dynamic programming.',
    hostName: 'Lan',
    state: 'focusing',
    online: 3,
    capacity: 6,
    anchorId: 'T1',
    seats: [
      { seatId: 's01', name: 'Lan' },
      { seatId: 's02', name: 'Minh' },
      { seatId: 's03', name: null },
    ],
    matches: true,
  },
  {
    roomId: '22222222-2222-4222-8222-222222222222',
    title: 'Linear Algebra Sprint',
    topic: 'Mathematics',
    description: 'Eigenvalues and vector spaces.',
    hostName: 'Huy',
    state: 'open',
    online: 2,
    capacity: 8,
    anchorId: 'T2',
    seats: [
      { seatId: 's01', name: 'Huy' },
      { seatId: 's02', name: 'Trang' },
    ],
    matches: true,
  },
  {
    roomId: '33333333-3333-4333-8333-333333333333',
    title: 'Quiet Reading Corner',
    topic: 'Literature',
    description: null,
    hostName: 'Mai',
    state: 'break',
    online: 0,
    capacity: 10,
    anchorId: 'T3',
    seats: [],
    matches: true,
  },
];
