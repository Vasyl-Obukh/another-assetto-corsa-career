import {
  useCallback, useEffect, useRef, useState,
} from 'react';

import type { ClutchInputsState } from './types.ts';
import type { ClutchBinding, ClutchInput, InputDevice } from '../../../../shared/types';
import { useSettings } from '@/app';
import { followAxes } from '@/lib/clutch';
import type { AxisTracks } from '@/lib/clutch';
import { invoke, subscribe, toDisplayableError } from '@/lib/ipc';
import type { DisplayableError } from '@/lib/ipc';

export type { ClutchInputsState } from './types.ts';

/**
 * Reads the connected wheel and pedals while mounted, and binds the player's
 * clutches off them.
 * @returns The devices, and the commands that bind
 */
export const useClutchInputs = (): ClutchInputsState => {
  const { settings, patch } = useSettings();
  const [devices, setDevices] = useState<readonly InputDevice[]>([]);
  const [listening, setListening] = useState<ClutchInput | null>(null);
  const [travel, setTravel] = useState(0);
  const [error, setError] = useState<DisplayableError | null>(null);
  const [ready, setReady] = useState(false);
  // Null until the fresh reading a bind asks for has begun.
  const tracks = useRef<AxisTracks | null>(null);
  // Read when a binding lands rather than when it was asked for, or a slow copy
  // would undo what the other clutch was set to meanwhile.
  const clutch = useRef(settings.clutch);
  useEffect(() => { clutch.current = settings.clutch; }, [settings.clutch]);

  const fail = useCallback((thrown: unknown): void => { setError(toDisplayableError(thrown)); }, []);
  const keep = useCallback((input: ClutchInput, binding: ClutchBinding | null): void => {
    patch({ clutch: { ...clutch.current, [input]: binding } });
  }, [patch]);

  useEffect(() => {
    invoke('clutch:watch', undefined).catch(fail);

    return () => { invoke('clutch:unwatch', undefined).catch(() => undefined); };
  }, [fail]);

  useEffect(() => subscribe('clutch:inputs', (next) => {
    setDevices(next);
    if (listening === null || tracks.current === null) return;

    // Where each axis rests is only known once it has been read.
    if (next.some(({ values }) => values.length > 0)) setReady(true);
    const followed = followAxes(tracks.current, next);
    tracks.current = followed.tracks;
    setTravel(followed.travel);
    if (!followed.bound) return;

    keep(listening, followed.bound);
    setListening(null);
  }), [listening, keep]);

  return {
    devices,
    listening,
    ready,
    travel,
    error,
    bind: (input) => {
      tracks.current = null;
      setReady(false);
      setTravel(0);
      setError(null);
      setListening(input);
      // Read afresh, which finds a device switched on since the page opened.
      // Followed from there on, the new reading's first places being no move.
      invoke('clutch:watch', undefined).then(() => { tracks.current = {}; }, fail);
    },
    cancel: () => setListening(null),
    copy: (input) => {
      invoke('clutch:bound', undefined).then(
        (binding) => { keep(input, binding); setError(null); },
        fail,
      );
    },
    clear: (input) => keep(input, null),
    dismissError: () => setError(null),
  };
};
