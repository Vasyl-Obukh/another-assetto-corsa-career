import { createLucideIcon } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

import type { ClutchInput } from '../../../../shared/types';

/**
 * Three pedals, which Lucide has no icon of.
 */
export const PedalsIcon = createLucideIcon('pedals', [
  ['rect', {
    x: '3', y: '4', width: '5', height: '11', rx: '1.5', key: 'left',
  }],
  ['rect', {
    x: '10', y: '4', width: '5', height: '11', rx: '1.5', key: 'middle',
  }],
  ['rect', {
    x: '17', y: '4', width: '4', height: '13', rx: '1.5', key: 'right',
  }],
  ['path', { d: 'M5.5 15v5M12.5 15v5M19 17v3', key: 'arms' }],
]);

/**
 * A steering wheel, which Lucide has none of either.
 */
const WheelIcon = createLucideIcon('steering-wheel', [
  ['circle', {
    cx: '12', cy: '12', r: '9', key: 'rim',
  }],
  ['circle', {
    cx: '12', cy: '12', r: '2.5', key: 'hub',
  }],
  ['path', { d: 'm3.5 10.5 6.1 1M20.5 10.5l-6.1 1M12 14.5V21', key: 'spokes' }],
]);

/**
 * The picture each clutch goes by.
 */
export const CLUTCH_ICON: Readonly<Record<ClutchInput, LucideIcon>> = {
  pedals: PedalsIcon,
  wheel: WheelIcon,
};
