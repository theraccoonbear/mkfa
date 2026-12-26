import { requireOptionalNativeModule } from 'expo';

interface Native {
  /** Puts a style into MapLibre's store, where MapLibre finds it under this address. */
  putStyle(url: string, style: string): Promise<void>;
}

/** Only Android has it. */
export const keptMap = requireOptionalNativeModule<Native>('MkfaKeptMap') ?? undefined;
