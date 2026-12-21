import { useCallback, useRef, useState } from "react";
import type { AISuggestions, SmartModeConfig, SmartModeSourceFile } from "@/lib/smart-mode";
import {
  analyzeSourceFiles,
  combinedMaterial,
  createSourceFileEntry,
  processSourceFile,
} from "@/lib/smart-mode";
import type { LengthPreset } from "@/lib/types";
import { LENGTH_PRESETS, presetForSliderValue } from "@/lib/length-detail";
import type { QuestionType } from "@/lib/types";

export interface UseSmartModeResult {
  config: SmartModeConfig;
  suggestions: AISuggestions;
  setConfig: (config: Partial<SmartModeConfig>) => void;
  setSuggestions: (suggestions: Partial<AISuggestions>) => void;
  addFiles: (files: File[]) => void;
  processFiles: (files?: SmartModeSourceFile[]) => Promise<void>;
  removeFile: (id: string) => void;
  clearFiles: () => void;
  isLoading: boolean;
  material: string;
}

/**
 * Merges freshly processed entries into a file list keyed by id, keeping
 * every entry the processed run did not touch exactly as it is. Pure, so
 * the post-processing write in `processFiles` can apply it to the *latest*
 * state instead of the snapshot the run started with.
 */
export function mergeProcessedFiles(
  prevFiles: SmartModeSourceFile[],
  processed: SmartModeSourceFile[],
): SmartModeSourceFile[] {
  return prevFiles.map((file) => processed.find((candidate) => candidate.id === file.id) ?? file);
}

export function useSmartMode(initialConfig?: Partial<SmartModeConfig>): UseSmartModeResult {
  const [config, setConfigState] = useState<SmartModeConfig>({
    enabled: initialConfig?.enabled ?? false,
    sourceFiles: initialConfig?.sourceFiles ?? [],
    autoConfigure: initialConfig?.autoConfigure ?? true,
    lengthPreset: initialConfig?.lengthPreset ?? "regular",
    lengthSliderValue: initialConfig?.lengthSliderValue ?? 50,
  });

  // Latest config, for the post-`await` half of `processFiles`: the closure
  // snapshot predates any file added or removed while processing ran.
  // (Same render-synced-ref pattern as `hiddenRef` in dashboard.tsx.)
  const configRef = useRef(config);
  configRef.current = config;

  const [suggestions, setSuggestionsState] = useState<AISuggestions>({});
  const [isLoading, setIsLoading] = useState(false);

  const setConfig = useCallback((updates: Partial<SmartModeConfig>) => {
    setConfigState((prev) => ({ ...prev, ...updates }));
  }, []);

  const setSuggestions = useCallback((updates: Partial<AISuggestions>) => {
    setSuggestionsState((prev) => ({ ...prev, ...updates }));
  }, []);

  const addFiles = useCallback((files: File[]) => {
    const entries = files.map(createSourceFileEntry);
    setConfigState((prev) => ({
      ...prev,
      enabled: true,
      sourceFiles: [...prev.sourceFiles, ...entries],
    }));
  }, []);

  const processFiles = useCallback(
    async (targets?: SmartModeSourceFile[]) => {
      const candidates = (targets ?? config.sourceFiles).filter(
        (file) => file.processingStatus !== "completed",
      );
      if (!candidates.length) return;

      setIsLoading(true);
      try {
        setConfigState((prev) => ({
          ...prev,
          sourceFiles: prev.sourceFiles.map((file) =>
            candidates.some((candidate) => candidate.id === file.id)
              ? { ...file, processingStatus: "processing" as const, processingError: undefined }
              : file,
          ),
        }));

        const processed: SmartModeSourceFile[] = [];
        for (const file of candidates) {
          processed.push(await processSourceFile({ ...file, processingStatus: "processing" }));
        }

        // Merge into the LATEST list, not the snapshot this run started
        // with: a file added mid-processing must survive, and one removed
        // mid-processing must not resurrect (bug-hunt #12). The functional
        // update is the authoritative write; the ref snapshot is only for
        // the analysis below, which needs the merged list synchronously.
        const mergedFiles = mergeProcessedFiles(configRef.current.sourceFiles, processed);
        setConfigState((prev) => ({
          ...prev,
          sourceFiles: mergeProcessedFiles(prev.sourceFiles, processed),
        }));

        // Analyse the combined text and propose a starting configuration.
        const analysis = await analyzeSourceFiles(mergedFiles);
        if (analysis.suggestions) {
          setSuggestionsState((prev) => ({ ...prev, ...analysis.suggestions }));
        }
        if (configRef.current.autoConfigure) {
          setConfigState((prev) => ({
            ...prev,
            autoConfigure: true,
            lengthPreset: analysis.config.lengthPreset,
            lengthSliderValue: analysis.config.lengthSliderValue,
          }));
        }
      } finally {
        setIsLoading(false);
      }
    },
    [config.autoConfigure, config.sourceFiles],
  );

  const removeFile = useCallback((id: string) => {
    setConfigState((prev) => ({
      ...prev,
      sourceFiles: prev.sourceFiles.filter((file) => file.id !== id),
    }));
  }, []);

  const clearFiles = useCallback(() => {
    setConfigState((prev) => ({
      ...prev,
      sourceFiles: [],
      enabled: false,
      autoConfigure: true,
    }));
    setSuggestionsState({});
  }, []);

  return {
    config,
    suggestions,
    setConfig,
    setSuggestions,
    addFiles,
    processFiles,
    removeFile,
    clearFiles,
    isLoading,
    material: combinedMaterial(config.sourceFiles),
  };
}

/** Shared length/detail state used by Prompt Studio surfaces. */
export function useLengthSettings(
  initialPreset: LengthPreset = "regular",
  initialSliderValue: number = LENGTH_PRESETS[initialPreset].sliderValue,
) {
  const [lengthPreset, setLengthPresetState] = useState<LengthPreset>(initialPreset);
  const [lengthSliderValue, setLengthSliderValue] = useState<number>(initialSliderValue);

  const setPreset = useCallback((preset: LengthPreset) => {
    setLengthPresetState(preset);
    setLengthSliderValue(LENGTH_PRESETS[preset].sliderValue);
  }, []);

  const setSliderValue = useCallback((value: number) => {
    const clamped = Math.min(100, Math.max(0, Math.round(value)));
    setLengthSliderValue(clamped);
    setLengthPresetState(presetForSliderValue(clamped));
  }, []);

  return {
    lengthPreset,
    lengthSliderValue,
    setPreset,
    setSliderValue,
  };
}

/** Kept for callers that only need the type list. */
export type { QuestionType };
