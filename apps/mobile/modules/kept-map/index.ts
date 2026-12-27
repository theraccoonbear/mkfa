import { requireOptionalNativeModule } from 'expo';

interface Native {
  /**
   * Resolves when MapLibre can be asked for kept maps. MapLibre React Native asks from another
   * thread than the one that sets MapLibre up: too early it fails, or ends the app.
   */
  ready(): Promise<void>;
  /** Puts a style into MapLibre's store, where MapLibre finds it under this address. */
  putStyle(url: string, style: string): Promise<void>;
}

/** Only Android has it. */
export const keptMap = requireOptionalNativeModule<Native>('MkfaKeptMap') ?? undefined;
