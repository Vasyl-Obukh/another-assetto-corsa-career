import { useEffect, useState } from 'react';

import type { ClutchInput } from '../../../../shared/types';
import { invoke } from '@/lib/ipc';

/**
 * Which clutch Auto comes to for a car.
 * @param car The car's folder name, or null to ask nothing
 * @returns The clutch, null when the car's data does not say, or undefined
 * until it is read
 */
export const useClutchForCar = (car: string | null): ClutchInput | null | undefined => {
  const [read, setRead] = useState<{ car: string; input: ClutchInput | null } | null>(null);

  useEffect(() => {
    if (car === null) return undefined;

    let live = true;
    invoke('clutch:forCar', { car }).then(
      (input) => { if (live) setRead({ car, input }); },
      () => { if (live) setRead({ car, input: null }); },
    );

    return () => { live = false; };
  }, [car]);

  return read?.car === car ? read?.input : undefined;
};
