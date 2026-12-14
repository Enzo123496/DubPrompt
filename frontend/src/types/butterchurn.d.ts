// Types minimaux pour butterchurn et butterchurn-presets, qui ne fournissent pas les leurs.
// On ne décrit que ce que l'application utilise.

declare module 'butterchurn' {
  /** Échantillons audio (0 à 255, 128 = silence), comme getByteTimeDomainData. */
  export interface ButterchurnAudioLevels {
    timeByteArray: Uint8Array;
    timeByteArrayL: Uint8Array;
    timeByteArrayR: Uint8Array;
  }

  export interface ButterchurnVisualizer {
    render(options?: { audioLevels?: ButterchurnAudioLevels; elapsedTime?: number }): void;
    loadPreset(preset: object, blendTime?: number): void;
    setRendererSize(width: number, height: number): void;
  }

  export interface ButterchurnStatic {
    createVisualizer(
      context: AudioContext | null,
      canvas: HTMLCanvasElement,
      options: { width: number; height: number; pixelRatio?: number; textureRatio?: number },
    ): ButterchurnVisualizer;
  }

  const butterchurn: ButterchurnStatic;
  export default butterchurn;
}

declare module 'butterchurn/lib/isSupported.min.js' {
  const isSupported: () => boolean;
  export default isSupported;
}

declare module 'butterchurn-presets' {
  const presets: { getPresets(): Record<string, object> };
  export default presets;
}

declare module 'butterchurn-presets/lib/butterchurnPresetsExtra.min.js' {
  const presets: { getPresets(): Record<string, object> };
  export default presets;
}

declare module 'butterchurn-presets/lib/butterchurnPresetsExtra2.min.js' {
  const presets: { getPresets(): Record<string, object> };
  export default presets;
}

declare module 'butterchurn-presets/lib/butterchurnPresetsMD1.min.js' {
  const presets: { getPresets(): Record<string, object> };
  export default presets;
}
