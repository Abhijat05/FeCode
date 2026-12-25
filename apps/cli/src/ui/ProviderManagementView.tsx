import React, { useState, useEffect, useRef, useCallback } from "react";
import { Box, Text, useInput, useStdout } from "ink";
import { symbols } from "./symbols.js";
import type {
  StoredProviderProfile,
  ProviderProfileStore,
  CredentialStore,
  ConnectionTestResult,
  DiscoveredModel
} from "@fecode/agent";
import {
  testProviderConnection,
  discoverAvailableModels,
  getCuratedDefaultModels,
  sanitizeApiKey,
  sanitizeBaseUrl
} from "@fecode/agent";
import { EnhancedTextInput } from "./EnhancedTextInput.js";
import { truncateText } from "./AppShell.js";

export interface ProviderManagementViewProps {
  initialMode?: "onboarding" | "list" | "add" | "edit" | "show" | "test" | "confirm-delete";
  selectedProfileId?: string;
  profileStore: ProviderProfileStore;
  credentialStore: CredentialStore;
  onActivateProfile?: (profile: StoredProviderProfile) => Promise<void>;
  onClose: () => void;
  terminalColumns?: number;
  terminalRows?: number;
}

interface ProviderOption {
  id: string;
  name: string;
  defaultModel: string;
  defaultBaseUrl?: string;
}

const PROVIDER_OPTIONS: ProviderOption[] = [
  { id: "gemini", name: "Google Gemini", defaultModel: "gemini-2.5-flash" },
  { id: "openai", name: "OpenAI", defaultModel: "gpt-4o" },
  { id: "ollama", name: "Ollama", defaultModel: "qwen2.5-coder", defaultBaseUrl: "http://localhost:11434/v1" },
  { id: "openai-compatible", name: "OpenAI-compatible", defaultModel: "deepseek-ai/deepseek-v4.1-flash", defaultBaseUrl: "https://integrate.api.nvidia.com/v1" },
  { id: "sarvam", name: "Sarvam AI", defaultModel: "sarvam-105b", defaultBaseUrl: "https://api.sarvam.ai/v2" }
];

export const ProviderManagementView: React.FC<ProviderManagementViewProps> = ({
  initialMode = "onboarding",
  selectedProfileId: initialSelectedId,
  profileStore,
  credentialStore: _credentialStore,
  onActivateProfile,
  onClose,
  terminalColumns,
  terminalRows
}) => {
  const { stdout } = useStdout();
  const effectiveTerminalColumns = terminalColumns ?? stdout?.columns ?? 80;
  const effectiveTerminalRows = terminalRows ?? stdout?.rows ?? 24;
  const [mode, setMode] = useState<"onboarding-select" | "list" | "form" | "testing" | "show" | "confirm-delete">(
    initialMode === "onboarding" || initialMode === "add"
      ? "onboarding-select"
      : initialMode === "show"
        ? "show"
        : initialMode === "confirm-delete"
          ? "confirm-delete"
          : "list"
  );

  const [profiles, setProfiles] = useState<StoredProviderProfile[]>([]);
  const [activeProfileId, setActiveProfileId] = useState<string | undefined>();
  const [selectedListIndex, setSelectedListIndex] = useState(0);
  const [selectedProviderIndex, setSelectedProviderIndex] = useState(0);

  // Form states
  const [editingProfileId, setEditingProfileId] = useState<string | undefined>();
  const [formProviderId, setFormProviderId] = useState("gemini");
  const [formDisplayName, setFormDisplayName] = useState("");
  const [formApiKey, setFormApiKey] = useState("");
  const [formModel, setFormModel] = useState("");
  const [formBaseUrl, setFormBaseUrl] = useState("");
  const [formFieldIndex, setFormFieldIndex] = useState(0);
  const [formError, setFormError] = useState<string | null>(null);

  // Model discovery states
  const [discoveredModels, setDiscoveredModels] = useState<DiscoveredModel[]>(() =>
    getCuratedDefaultModels("gemini")
  );
  const [isDiscovering, setIsDiscovering] = useState(false);
  const [modelSelectIndex, setModelSelectIndex] = useState(0);
  const [isCustomModel, setIsCustomModel] = useState(false);
  const [discoveryError, setDiscoveryError] = useState<string | null>(null);
  const discoveryAbortRef = useRef<AbortController | null>(null);

  // Connection test states
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);
  const [isTesting, setIsTesting] = useState(false);
  const testAbortControllerRef = useRef<AbortController | null>(null);

  // Abort in-flight discovery on unmount
  useEffect(() => {
    return () => {
      if (discoveryAbortRef.current) {
        discoveryAbortRef.current.abort();
      }
    };
  }, []);

  // Load profiles on mount and mode change
  const reloadProfiles = useCallback(async () => {
    try {
      const list = await profileStore.getProfiles();
      const active = await profileStore.getActiveProfile();
      setProfiles(list);
      setActiveProfileId(active?.id);
    } catch {
      // Ignore load error
    }
  }, [profileStore]);

  useEffect(() => {
    reloadProfiles();
  }, [reloadProfiles]);

  // When initialSelectedId is provided, focus that profile
  useEffect(() => {
    if (initialSelectedId && profiles.length > 0) {
      const idx = profiles.findIndex((p) => p.id === initialSelectedId);
      if (idx >= 0) {
        setSelectedListIndex(idx);
      }
    }
  }, [initialSelectedId, profiles]);

  // Auto-fill form when entering form mode
  const setupFormForProvider = (providerId: string, profileToEdit?: StoredProviderProfile) => {
    const opt = PROVIDER_OPTIONS.find((p) => p.id === providerId) || PROVIDER_OPTIONS[0];
    setFormProviderId(providerId);
    setFormError(null);
    setFormFieldIndex(0);

    const curated = getCuratedDefaultModels(providerId);
    setDiscoveredModels(curated);
    setIsDiscovering(false);
    setDiscoveryError(null);

    if (profileToEdit) {
      setEditingProfileId(profileToEdit.id);
      setFormDisplayName(profileToEdit.displayName);
      setFormModel(profileToEdit.model);
      setFormBaseUrl(profileToEdit.baseUrl || opt.defaultBaseUrl || "");
      setFormApiKey(""); // Do not show existing secret
      const matchIdx = curated.findIndex((m) => m.id === profileToEdit.model);
      if (matchIdx >= 0) {
        setModelSelectIndex(matchIdx);
        setIsCustomModel(false);
      } else {
        setModelSelectIndex(curated.length);
        setIsCustomModel(true);
      }
    } else {
      setEditingProfileId(undefined);
      setFormDisplayName(opt.name === "OpenAI-compatible" ? "NVIDIA NIM" : opt.name);
      setFormModel(opt.defaultModel);
      setFormBaseUrl(opt.defaultBaseUrl || "");
      setFormApiKey("");
      const matchIdx = curated.findIndex((m) => m.id === opt.defaultModel);
      setModelSelectIndex(matchIdx >= 0 ? matchIdx : 0);
      setIsCustomModel(false);
    }
    setMode("form");
  };

  const currentProfile = profiles[selectedListIndex] || null;

  const handleCancelOrBack = useCallback(() => {
    if (profiles.length > 0 || initialMode === "list") {
      setMode("list");
    } else {
      onClose();
    }
  }, [profiles.length, initialMode, onClose]);

  // Run connection test
  const startConnectionTest = async (options: {
    providerId: string;
    model: string;
    apiKey?: string;
    baseUrl?: string;
  }) => {
    setIsTesting(true);
    setTestResult(null);
    setMode("testing");

    const abortController = new AbortController();
    testAbortControllerRef.current = abortController;

    try {
      const cleanApiKey = sanitizeApiKey(options.apiKey);
      const cleanBaseUrl = sanitizeBaseUrl(options.baseUrl);
      const result = await testProviderConnection({
        providerId: options.providerId,
        model: options.model,
        apiKey: cleanApiKey || undefined,
        baseUrl: cleanBaseUrl,
        signal: abortController.signal
      });
      setTestResult(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setTestResult({
        success: false,
        providerId: options.providerId,
        model: options.model,
        steps: { authentication: "failed", modelAvailable: "failed" },
        durationMs: 0,
        message: msg
      });
    } finally {
      setIsTesting(false);
      testAbortControllerRef.current = null;
    }
  };

  // Save profile and clean up sensitive buffers
  const handleSaveProfile = async () => {
    try {
      const cleanApiKey = sanitizeApiKey(formApiKey);
      const cleanBaseUrl = sanitizeBaseUrl(formBaseUrl);
      const saved = await profileStore.saveProfile({
        id: editingProfileId,
        providerId: formProviderId,
        displayName: formDisplayName.trim() || formProviderId,
        model: formModel.trim(),
        baseUrl: cleanBaseUrl,
        apiKey: cleanApiKey || undefined
      });

      // Clear memory buffer of secret
      setFormApiKey("");

      if (onActivateProfile) {
        await onActivateProfile(saved);
      }

      await reloadProfiles();

      if (initialMode === "onboarding") {
        onClose();
      } else {
        setMode("list");
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setFormError(`Failed to save profile: ${msg}`);
      setMode("form");
    }
  };

  // Calculate field list for form mode
  const getFormFields = useCallback(() => {
    switch (formProviderId) {
      case "gemini":
        return [
          { id: "apiKey", label: "API Key", value: formApiKey, setValue: setFormApiKey, mask: "*" },
          { id: "model", label: "Model ID", value: formModel, setValue: setFormModel }
        ];
      case "openai":
        return [
          { id: "apiKey", label: "API Key", value: formApiKey, setValue: setFormApiKey, mask: "*" },
          { id: "model", label: "Model ID", value: formModel, setValue: setFormModel },
          { id: "baseUrl", label: "Base URL (optional)", value: formBaseUrl, setValue: setFormBaseUrl }
        ];
      case "ollama":
        return [
          { id: "baseUrl", label: "Base URL", value: formBaseUrl, setValue: setFormBaseUrl },
          { id: "model", label: "Model ID", value: formModel, setValue: setFormModel }
        ];
      case "openai-compatible":
        return [
          { id: "displayName", label: "Provider Name", value: formDisplayName, setValue: setFormDisplayName },
          { id: "baseUrl", label: "Base URL", value: formBaseUrl, setValue: setFormBaseUrl },
          { id: "apiKey", label: "API Key", value: formApiKey, setValue: setFormApiKey, mask: "*" },
          { id: "model", label: "Model ID", value: formModel, setValue: setFormModel }
        ];
      case "sarvam":
        return [
          { id: "apiKey", label: "API Key", value: formApiKey, setValue: setFormApiKey, mask: "*" },
          { id: "model", label: "Model ID", value: formModel, setValue: setFormModel },
          { id: "baseUrl", label: "Base URL (optional)", value: formBaseUrl, setValue: setFormBaseUrl }
        ];
      default:
        return [
          { id: "apiKey", label: "API Key", value: formApiKey, setValue: setFormApiKey, mask: "*" },
          { id: "model", label: "Model ID", value: formModel, setValue: setFormModel }
        ];
    }
  }, [formProviderId, formApiKey, formModel, formBaseUrl, formDisplayName]);

  const formFields = getFormFields();

  // Run model discovery
  const triggerDiscovery = useCallback(
    async (apiKeyOverride?: string, baseUrlOverride?: string) => {
      if (discoveryAbortRef.current) {
        discoveryAbortRef.current.abort();
      }
      const abortController = new AbortController();
      discoveryAbortRef.current = abortController;

      setIsDiscovering(true);
      setDiscoveryError(null);

      let keyToUse = sanitizeApiKey(apiKeyOverride ?? formApiKey) || undefined;
      const urlToUse = sanitizeBaseUrl(baseUrlOverride ?? formBaseUrl);

      if (!keyToUse && editingProfileId) {
        try {
          const resolved = await profileStore.getResolvedProfile(editingProfileId);
          if (resolved?.apiKey) {
            keyToUse = resolved.apiKey;
          }
        } catch {
          // Ignore
        }
      }

      try {
        const result = await discoverAvailableModels({
          providerId: formProviderId,
          apiKey: keyToUse,
          baseUrl: urlToUse,
          signal: abortController.signal
        });

        if (abortController.signal.aborted) {
          return;
        }

        setIsDiscovering(false);

        if (result.models && result.models.length > 0) {
          setDiscoveredModels(result.models);
          setModelSelectIndex(0);
          setFormModel(result.models[0].id);
        }

        if (!result.success) {
          setDiscoveryError(result.error || "Model discovery failed.");
        } else {
          setDiscoveryError(null);
        }
      } catch (err: unknown) {
        if (abortController.signal.aborted) {
          return;
        }
        setIsDiscovering(false);
        const msg = err instanceof Error ? err.message : String(err);
        setDiscoveryError(msg);
      }
    },
    [formProviderId, formApiKey, formBaseUrl, editingProfileId, profileStore]
  );

  const handleFieldSubmit = useCallback(
    (submittedValue?: string) => {
      const currentField = formFields[formFieldIndex];

      if (currentField?.id === "model" && submittedValue !== undefined) {
        setFormModel(submittedValue);
      }
      if (currentField?.id === "apiKey" && submittedValue !== undefined) {
        setFormApiKey(sanitizeApiKey(submittedValue));
      }
      if (currentField?.id === "baseUrl" && submittedValue !== undefined) {
        setFormBaseUrl(sanitizeBaseUrl(submittedValue) || "");
      }

      if (formFieldIndex < formFields.length - 1) {
        const nextIdx = formFieldIndex + 1;
        setFormFieldIndex(nextIdx);

        // Transitioning into model field: automatically discover models
        if (formFields[nextIdx]?.id === "model") {
          const effectiveApiKey =
            currentField?.id === "apiKey"
              ? sanitizeApiKey(submittedValue ?? formApiKey)
              : sanitizeApiKey(formApiKey);
          const effectiveBaseUrl =
            currentField?.id === "baseUrl"
              ? sanitizeBaseUrl(submittedValue ?? formBaseUrl)
              : sanitizeBaseUrl(formBaseUrl);

          triggerDiscovery(effectiveApiKey, effectiveBaseUrl);
        }
      } else {
        // Validate
        const effectiveApiKey = sanitizeApiKey(
          currentField?.id === "apiKey" && submittedValue !== undefined
            ? submittedValue
            : formApiKey
        );
        const effectiveModel =
          currentField?.id === "model" && submittedValue !== undefined
            ? submittedValue
            : formModel;
        const effectiveBaseUrl = sanitizeBaseUrl(
          currentField?.id === "baseUrl" && submittedValue !== undefined
            ? submittedValue
            : formBaseUrl
        ) || "";

        if (formProviderId !== "ollama" && !effectiveApiKey && !editingProfileId) {
          setFormError("API key is required.");
          return;
        }
        if (!effectiveModel.trim()) {
          setFormError("Model ID is required.");
          return;
        }
        if (
          (formProviderId === "ollama" || formProviderId === "openai-compatible") &&
          !effectiveBaseUrl
        ) {
          setFormError("Base URL is required.");
          return;
        }

        // Test connection
        startConnectionTest({
          providerId: formProviderId,
          model: effectiveModel.trim(),
          apiKey: effectiveApiKey || undefined,
          baseUrl: effectiveBaseUrl || undefined
        });
      }
    },
    [
      formFields,
      formFieldIndex,
      formApiKey,
      formModel,
      formBaseUrl,
      formProviderId,
      editingProfileId,
      triggerDiscovery
    ]
  );

  // Keyboard navigation
  useInput((input, key) => {
    // Escape behavior
    if (key.escape || input === "\x1b") {
      if (mode === "testing") {
        if (testAbortControllerRef.current) {
          testAbortControllerRef.current.abort();
        }
        setMode("form");
        return;
      }
      if (mode === "form") {
        if (formFields[formFieldIndex]?.id === "model" && isCustomModel) {
          setIsCustomModel(false);
          if (modelSelectIndex >= discoveredModels.length) {
            setModelSelectIndex(0);
            if (discoveredModels[0]) {
              setFormModel(discoveredModels[0].id);
            }
          } else if (discoveredModels[modelSelectIndex]) {
            setFormModel(discoveredModels[modelSelectIndex].id);
          }
          return;
        }
        if (discoveryAbortRef.current) {
          discoveryAbortRef.current.abort();
        }
        setIsDiscovering(false);
        setFormApiKey("");
        if (editingProfileId) {
          setMode("list");
        } else {
          setMode("onboarding-select");
        }
        return;
      }
      if (mode === "show" || mode === "confirm-delete") {
        setMode("list");
        return;
      }
      if (mode === "list") {
        onClose();
        return;
      }
      if (mode === "onboarding-select") {
        handleCancelOrBack();
        return;
      }
      return;
    }

    // Mode: form
    if (mode === "form") {
      if (key.tab) {
        if (key.shift) {
          setFormFieldIndex((prev) => Math.max(0, prev - 1));
        } else {
          setFormFieldIndex((prev) => Math.min(formFields.length - 1, prev + 1));
        }
        return;
      }

      const currentField = formFields[formFieldIndex];
      if (currentField?.id === "model" && !isCustomModel) {
        if (isDiscovering) {
          return;
        }

        const totalOptions = discoveredModels.length + 1;
        const currentSelectedIndex = Math.max(0, Math.min(modelSelectIndex, totalOptions - 1));

        if (key.upArrow) {
          const prev = (currentSelectedIndex - 1 + totalOptions) % totalOptions;
          setModelSelectIndex(prev);
          if (prev < discoveredModels.length) {
            setFormModel(discoveredModels[prev].id);
          } else {
            setFormModel("");
          }
          return;
        }

        if (key.downArrow) {
          const next = (currentSelectedIndex + 1) % totalOptions;
          setModelSelectIndex(next);
          if (next < discoveredModels.length) {
            setFormModel(discoveredModels[next].id);
          } else {
            setFormModel("");
          }
          return;
        }

        if (input && input.toLowerCase() === "r") {
          triggerDiscovery();
          return;
        }

        if (input && input.toLowerCase() === "m") {
          setIsCustomModel(true);
          return;
        }

        if (key.return) {
          if (modelSelectIndex === discoveredModels.length) {
            setIsCustomModel(true);
          } else {
            const chosen = discoveredModels[modelSelectIndex];
            const chosenModelId = chosen ? chosen.id : formModel;
            setFormModel(chosenModelId);
            handleFieldSubmit(chosenModelId);
          }
          return;
        }
      }
    }

    // 1. Mode: onboarding-select
    if (mode === "onboarding-select") {
      const totalOptions = PROVIDER_OPTIONS.length + 1;
      if (key.upArrow) {
        setSelectedProviderIndex((prev) => (prev > 0 ? prev - 1 : totalOptions - 1));
        return;
      }
      if (key.downArrow) {
        setSelectedProviderIndex((prev) => (prev < totalOptions - 1 ? prev + 1 : 0));
        return;
      }
      if (key.return) {
        if (selectedProviderIndex === PROVIDER_OPTIONS.length) {
          handleCancelOrBack();
          return;
        }
        const chosen = PROVIDER_OPTIONS[selectedProviderIndex];
        if (chosen) {
          setupFormForProvider(chosen.id);
        }
        return;
      }
      if (input === "q" || input === "b") {
        handleCancelOrBack();
        return;
      }
    }

    // 2. Mode: list
    if (mode === "list") {
      if (key.upArrow) {
        setSelectedListIndex((prev) => (prev > 0 ? prev - 1 : Math.max(0, profiles.length - 1)));
        return;
      }
      if (key.downArrow) {
        setSelectedListIndex((prev) => (prev < profiles.length - 1 ? prev + 1 : 0));
        return;
      }
      if (key.return || input === "a") {
        // Activate selected profile
        if (currentProfile) {
          profileStore.setActiveProfile(currentProfile.id).then(() => {
            setActiveProfileId(currentProfile.id);
            if (onActivateProfile) {
              onActivateProfile(currentProfile);
            }
          });
        }
        return;
      }
      if (input === "t") {
        // Test connection of selected profile
        if (currentProfile) {
          profileStore.getResolvedProfile(currentProfile.id).then((resolved) => {
            if (resolved) {
              startConnectionTest({
                providerId: resolved.profile.providerId,
                model: resolved.profile.model,
                apiKey: resolved.apiKey,
                baseUrl: resolved.profile.baseUrl
              });
            }
          });
        }
        return;
      }
      if (input === "n") {
        setSelectedProviderIndex(0);
        setMode("onboarding-select");
        return;
      }
      if (input === "e") {
        if (currentProfile) {
          setupFormForProvider(currentProfile.providerId, currentProfile);
        }
        return;
      }
      if (input === "d") {
        if (currentProfile) {
          setMode("confirm-delete");
        }
        return;
      }
      if (input === "s") {
        if (currentProfile) {
          setMode("show");
        }
        return;
      }
      if (input === "q") {
        onClose();
        return;
      }
    }

    // 3. Mode: confirm-delete
    if (mode === "confirm-delete") {
      if (input.toLowerCase() === "y" && currentProfile) {
        profileStore.deleteProfile(currentProfile.id).then(() => {
          reloadProfiles();
          setSelectedListIndex(0);
          setMode("list");
        });
        return;
      }
      if (input.toLowerCase() === "n" || key.escape) {
        setMode("list");
        return;
      }
    }

    // 4. Mode: show
    if (mode === "show") {
      if (key.return || key.escape || input === "q" || input === "b") {
        setMode("list");
        return;
      }
    }

    // 5. Mode: testing
    if (mode === "testing" && !isTesting && testResult) {
      if (key.return) {
        handleSaveProfile();
        return;
      }
      if (input.toLowerCase() === "r") {
        startConnectionTest({
          providerId: formProviderId,
          model: formModel,
          apiKey: formApiKey,
          baseUrl: formBaseUrl
        });
        return;
      }
      if (input.toLowerCase() === "e") {
        setMode("form");
        return;
      }
    }
  });

  // -------------------------------------------------------------
  // RENDER: 1. Onboarding / Provider Selection
  // -------------------------------------------------------------
  if (mode === "onboarding-select") {
    const backOptionIndex = PROVIDER_OPTIONS.length;
    const isBackSelected = selectedProviderIndex === backOptionIndex;

    return (
      <Box
        flexDirection="column"
        borderStyle="round"
        borderColor="cyan"
        paddingX={2}
        paddingY={0}
        marginY={0}
      >
        <Box justifyContent="center" marginBottom={0}>
          <Text bold color="cyan">Welcome to FeCode</Text>
        </Box>
        <Box justifyContent="center" marginBottom={0}>
          <Text color="white">Configure your AI provider</Text>
        </Box>
        <Box marginBottom={0}>
          <Text color="gray">Select a provider:</Text>
        </Box>
        {PROVIDER_OPTIONS.map((opt, idx) => {
          const isSelected = idx === selectedProviderIndex;
          return (
            <Box key={opt.id} marginLeft={1}>
              <Text color={isSelected ? "cyan" : "gray"} bold={isSelected}>
                {isSelected ? "> " : "  "}
              </Text>
              <Text color={isSelected ? "white" : "gray"} bold={isSelected}>
                {opt.name}
              </Text>
              <Text color="gray"> ({opt.defaultModel})</Text>
            </Box>
          );
        })}
        <Box key="back-option" marginLeft={1} marginTop={0}>
          <Text color={isBackSelected ? "cyan" : "gray"} bold={isBackSelected}>
            {isBackSelected ? "> " : "  "}
          </Text>
          <Text color={isBackSelected ? "white" : "gray"} bold={isBackSelected}>
            {profiles.length > 0 || initialMode === "list"
              ? "[ Back to Provider List ]"
              : "[ Cancel / Exit to Main ]"}
          </Text>
        </Box>
        <Box marginTop={0}>
          <Text color="gray">
            Use ↑/↓ arrows to navigate, Enter to continue   [Esc / b / q] Back
          </Text>
        </Box>
      </Box>
    );
  }

  // -------------------------------------------------------------
  // RENDER: 2. Provider Configuration Form
  // -------------------------------------------------------------
  if (mode === "form") {
    return (
      <Box
        flexDirection="column"
        borderStyle="round"
        borderColor="cyan"
        paddingX={2}
        paddingY={0}
        marginY={0}
      >
        <Box marginBottom={0}>
          <Text bold color="cyan">
            {editingProfileId ? "Edit Provider Profile" : "Configure AI Provider"}
          </Text>
          <Text color="gray"> — {formDisplayName || formProviderId}</Text>
        </Box>

        {formError && (
          <Box marginY={0}>
            <Text color="red">{symbols.warning} {formError}</Text>
          </Box>
        )}

        {formFields.map((field, idx) => {
          const isFocused = idx === formFieldIndex;
          const isModelField = field.id === "model";

          return (
            <Box key={field.id} flexDirection="column" marginY={0}>
              <Box>
                <Text color={isFocused ? "cyan" : "gray"} bold={isFocused}>
                  {field.label}:{" "}
                </Text>
                {!isModelField ? (
                  isFocused ? (
                    <EnhancedTextInput
                      value={field.value}
                      onChange={(val) => {
                        field.setValue(val);
                        if (formError) setFormError(null);
                      }}
                      onSubmit={(val) => handleFieldSubmit(val)}
                      mask={field.mask}
                      focus={true}
                    />
                  ) : (
                    <Text color="white">
                      {field.mask
                        ? field.value
                          ? "*".repeat(field.value.length)
                          : editingProfileId
                            ? "[Unchanged]"
                            : "[Empty]"
                        : field.value || "[Empty]"}
                    </Text>
                  )
                ) : (
                  // Model field rendering
                  !isFocused ? (
                    <Text color="white">{field.value || "[Empty]"}</Text>
                  ) : isDiscovering ? (
                    <Text color="cyan">
                      ⟳ Detecting available models for this provider...
                    </Text>
                  ) : isCustomModel ? (
                    <EnhancedTextInput
                      value={field.value}
                      onChange={(val) => {
                        field.setValue(val);
                        if (formError) setFormError(null);
                      }}
                      onSubmit={(val) => handleFieldSubmit(val)}
                      focus={true}
                    />
                  ) : null
                )}
              </Box>

              {isModelField && isFocused && !isDiscovering && !isCustomModel && (() => {
                const totalOptions = discoveredModels.length + 1;
                const safeIndex = Math.max(0, Math.min(modelSelectIndex, totalOptions - 1));
                const maxVisibleOptions = Math.max(4, Math.min(12, effectiveTerminalRows - 14));
                const needsWindow = totalOptions > maxVisibleOptions;
                const windowSize = needsWindow ? Math.max(3, maxVisibleOptions - 2) : totalOptions;
                let windowStart = 0;
                if (needsWindow) {
                  const half = Math.floor(windowSize / 2);
                  windowStart = Math.max(0, safeIndex - half);
                  if (windowStart + windowSize > totalOptions) {
                    windowStart = Math.max(0, totalOptions - windowSize);
                  }
                }
                const windowEnd = Math.min(totalOptions, windowStart + windowSize);
                const visibleModels = discoveredModels.slice(
                  windowStart,
                  Math.min(windowEnd, discoveredModels.length)
                );
                const showCustomOption = windowEnd > discoveredModels.length;

                return (
                  <Box flexDirection="column" marginLeft={2}>
                    {needsWindow && windowStart > 0 && (
                      <Box key="models-scroll-up">
                        <Text color="gray" dimColor>
                          ▲ {windowStart} more above
                        </Text>
                      </Box>
                    )}
                    {visibleModels.map((m, sliceIdx) => {
                      const mIdx = windowStart + sliceIdx;
                      const isSelected = mIdx === safeIndex;
                      return (
                        <Box key={m.id}>
                          <Text color={isSelected ? "cyan" : "gray"} bold={isSelected}>
                            {isSelected ? "> " : "  "}
                          </Text>
                          <Text color={isSelected ? "white" : "gray"} bold={isSelected}>
                            {m.displayName || m.id}
                          </Text>
                          {m.displayName && m.displayName !== m.id && (
                            <Text color="gray"> ({m.id})</Text>
                          )}
                          {m.isRecommended && (
                            <Text color="green" bold>
                              {" "}(Recommended)
                            </Text>
                          )}
                        </Box>
                      );
                    })}
                    {showCustomOption && (
                      <Box key="custom-model-option">
                        <Text
                          color={safeIndex === discoveredModels.length ? "cyan" : "gray"}
                          bold={safeIndex === discoveredModels.length}
                        >
                          {safeIndex === discoveredModels.length ? "> " : "  "}
                        </Text>
                        <Text
                          color={safeIndex === discoveredModels.length ? "white" : "gray"}
                          bold={safeIndex === discoveredModels.length}
                        >
                          [ Custom Model ID... ]
                        </Text>
                      </Box>
                    )}
                    {needsWindow && windowEnd < totalOptions && (
                      <Box key="models-scroll-down">
                        <Text color="gray" dimColor>
                          ▼ {totalOptions - windowEnd} more below
                        </Text>
                      </Box>
                    )}

                    {discoveryError && (
                      <Box marginTop={0}>
                        <Text color="yellow">
                          {symbols.warning} Fallback models in use: {discoveryError}
                        </Text>
                      </Box>
                    )}

                    <Box marginTop={0}>
                      <Text color="gray">
                        [↑/↓] Select   [Enter] Confirm   [m] Custom ID   [r] Refresh
                      </Text>
                    </Box>
                  </Box>
                );
              })()}

              {isModelField && isFocused && isCustomModel && (
                <Box marginLeft={2}>
                  <Text color="gray" dimColor>
                    [Esc] Back to discovered models list
                  </Text>
                </Box>
              )}
            </Box>
          );
        })}

        <Box marginTop={0} flexDirection="column">
          <Text color="gray">
            [Tab / Enter] Next Field   [Shift+Tab] Prev Field   [Esc] Back
          </Text>
          <Text color="gray" dimColor>
            Credentials are securely encrypted in your OS Credential Manager.
          </Text>
        </Box>
      </Box>
    );
  }

  // -------------------------------------------------------------
  // RENDER: 3. Connection Testing Status & Outcome
  // -------------------------------------------------------------
  if (mode === "testing") {
    return (
      <Box
        flexDirection="column"
        borderStyle="round"
        borderColor={isTesting ? "cyan" : testResult?.success ? "green" : "red"}
        paddingX={2}
        paddingY={0}
        marginY={0}
      >
        <Box marginBottom={0}>
          <Text bold color={isTesting ? "cyan" : testResult?.success ? "green" : "red"}>
            {isTesting ? "Testing Connection..." : testResult?.success ? `${symbols.check} Connection Successful` : `${symbols.fail} Connection Failed`}
          </Text>
        </Box>

        {isTesting && (
          <Box marginY={0}>
            <Text color="cyan">Testing authentication and model availability for {formModel}...</Text>
          </Box>
        )}

        {!isTesting && testResult && (
          <Box flexDirection="column" marginY={0}>
            <Box>
              <Text color={testResult.steps.authentication === "success" ? "green" : "red"}>
                {testResult.steps.authentication === "success" ? `${symbols.check} ` : `${symbols.fail} `}
              </Text>
              <Text color="white">Authentication: {testResult.steps.authentication}</Text>
            </Box>
            <Box>
              <Text color={testResult.steps.modelAvailable === "success" ? "green" : "red"}>
                {testResult.steps.modelAvailable === "success" ? `${symbols.check} ` : `${symbols.fail} `}
              </Text>
              <Text color="white">Model Availability: {testResult.steps.modelAvailable}</Text>
            </Box>

            <Box marginTop={0}>
              <Text color={testResult.success ? "green" : "red"}>
                {testResult.message}
              </Text>
            </Box>

            {testResult.durationMs > 0 && (
              <Box marginTop={0}>
                <Text color="gray">Latency: {testResult.durationMs}ms</Text>
              </Box>
            )}
          </Box>
        )}

        <Box marginTop={0}>
          {!isTesting && testResult?.success ? (
            <Text color="green" bold>
              Press [Enter] to Save & Activate   [e] Edit Form   [Esc] Cancel
            </Text>
          ) : !isTesting ? (
            <Text color="gray">
              [r] Retry   [e] Edit Form   [Enter] Save Anyway   [Esc] Cancel
            </Text>
          ) : (
            <Text color="gray">Press [Esc] to cancel test</Text>
          )}
        </Box>
      </Box>
    );
  }

  // -------------------------------------------------------------
  // RENDER: 4. Profile Details View (Show)
  // -------------------------------------------------------------
  if (mode === "show" && currentProfile) {
    return (
      <Box
        flexDirection="column"
        borderStyle="round"
        borderColor="cyan"
        paddingX={2}
        paddingY={0}
        marginY={0}
      >
        <Box marginBottom={1}>
          <Text bold color="cyan">Provider Profile Details</Text>
          <Text color="white"> — {currentProfile.displayName}</Text>
        </Box>

        {(() => {
          const labelWidth = Math.min(
            22,
            Math.max(12, Math.floor((effectiveTerminalColumns - 8) * 0.4))
          );
          const rows: Array<{ label: string; value: string; color?: string }> = [
            {
              label: "Active Profile",
              value: currentProfile.id === activeProfileId ? "Yes" : "No",
              color: currentProfile.id === activeProfileId ? "green" : "gray"
            },
            { label: "Provider", value: currentProfile.providerId },
            { label: "Model", value: currentProfile.model },
            { label: "Display Name", value: currentProfile.displayName },
            ...(currentProfile.baseUrl
              ? [{ label: "Base URL", value: currentProfile.baseUrl }]
              : []),
            {
              label: "Credential Reference",
              value: currentProfile.credentialReference || "[None required]"
            },
            { label: "Credential Storage", value: "OS Credential Manager (Encrypted)" },
            { label: "Profile ID", value: currentProfile.id },
            { label: "Created At", value: currentProfile.createdAt },
            { label: "Updated At", value: currentProfile.updatedAt }
          ];
          return (
            <Box flexDirection="column">
              {rows.map((r) => (
                <Box key={r.label} flexDirection="row">
                  <Box width={labelWidth} flexShrink={0}>
                    <Text color="gray">{r.label}:</Text>
                  </Box>
                  <Box flexGrow={1} flexShrink={1}>
                    <Text color={r.color ?? "white"} wrap="wrap">
                      {r.value}
                    </Text>
                  </Box>
                </Box>
              ))}
            </Box>
          );
        })()}

        <Box marginTop={1}>
          <Text color="gray">[Esc / Enter / q] Back to profile list</Text>
        </Box>
      </Box>
    );
  }

  // -------------------------------------------------------------
  // RENDER: 5. Delete Confirmation
  // -------------------------------------------------------------
  if (mode === "confirm-delete" && currentProfile) {
    return (
      <Box
        flexDirection="column"
        borderStyle="round"
        borderColor="red"
        paddingX={2}
        paddingY={0}
        marginY={0}
      >
        <Box marginBottom={0}>
          <Text bold color="red">Delete Provider Profile?</Text>
        </Box>
        <Text color="white">
          Are you sure you want to delete profile &quot;{currentProfile.displayName}&quot; ({currentProfile.model})?
        </Text>
        <Text color="gray">
          This will permanently remove the profile and its stored OS credential.
        </Text>
        <Box marginTop={0}>
          <Text bold color="yellow">
            Press [y] to Confirm   [n / Esc] to Cancel
          </Text>
        </Box>
      </Box>
    );
  }

  // -------------------------------------------------------------
  // RENDER: 6. Profile List View
  // -------------------------------------------------------------
  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      borderColor="cyan"
      paddingX={2}
      paddingY={0}
      marginY={0}
    >
      <Box justifyContent="space-between" marginBottom={0}>
        <Text bold color="cyan">Saved Provider Profiles</Text>
        <Text color="gray">{profiles.length} profile{profiles.length === 1 ? "" : "s"}</Text>
      </Box>

      {profiles.length === 0 ? (
        <Box marginY={1}>
          <Text color="gray">No saved provider profiles. Press [n] to add one.</Text>
        </Box>
      ) : (() => {
        const maxVisible = Math.max(4, effectiveTerminalRows - 8);
        const startIdx =
          profiles.length > maxVisible
            ? Math.max(
                0,
                Math.min(
                  selectedListIndex - Math.floor(maxVisible / 2),
                  profiles.length - maxVisible
                )
              )
            : 0;
        const visibleProfiles = profiles.slice(startIdx, startIdx + maxVisible);
        const hiddenAbove = startIdx;
        const hiddenBelow = Math.max(0, profiles.length - (startIdx + visibleProfiles.length));

        return (
          <Box flexDirection="column" marginTop={1}>
            {hiddenAbove > 0 && (
              <Text color="gray" dimColor>
                ▲ {hiddenAbove} more above
              </Text>
            )}
            {visibleProfiles.map((p, relIdx) => {
              const idx = startIdx + relIdx;
              const isSelected = idx === selectedListIndex;
              const isActive = p.id === activeProfileId;
              const innerWidth = Math.max(30, effectiveTerminalColumns - 6);
              const nameColWidth = Math.min(20, Math.max(10, Math.floor((innerWidth - 14) * 0.4)));
              const modelColWidth = Math.min(30, Math.max(12, innerWidth - 14 - nameColWidth));
              return (
                <Box key={p.id}>
                  <Box flexShrink={0}>
                    <Text color={isSelected ? "cyan" : "gray"} bold={isSelected}>
                      {isSelected ? "> " : "  "}
                    </Text>
                  </Box>
                  <Box width={nameColWidth} flexShrink={0}>
                    <Text color={isSelected ? "white" : "gray"} bold={isSelected}>
                      {truncateText(p.displayName, nameColWidth - 1)}
                    </Text>
                  </Box>
                  <Box width={modelColWidth} flexShrink={1}>
                    <Text color="white">
                      {truncateText(p.model, modelColWidth - 1)}
                    </Text>
                  </Box>
                  {isActive && (
                    <Box flexShrink={0}>
                      <Text color="green" bold>
                        * [ACTIVE]
                      </Text>
                    </Box>
                  )}
                </Box>
              );
            })}
            {hiddenBelow > 0 && (
              <Text color="gray" dimColor>
                ▼ {hiddenBelow} more below
              </Text>
            )}
          </Box>
        );
      })()}

      <Box marginTop={1} flexDirection="row" flexWrap="wrap" columnGap={2}>
        {profiles.length === 0 ? (
          <>
            <Box flexShrink={0}><Text color="cyan" bold>[n] Add</Text></Box>
            <Box flexShrink={0}><Text color="gray">[Esc] Close</Text></Box>
          </>
        ) : (
          <>
            <Box flexShrink={0}><Text color="cyan" bold>[Enter/a] Activate</Text></Box>
            <Box flexShrink={0}><Text color="gray">[n] Add</Text></Box>
            <Box flexShrink={0}><Text color="gray">[s] Show</Text></Box>
            <Box flexShrink={0}><Text color="gray">[e] Edit</Text></Box>
            <Box flexShrink={0}><Text color="gray">[t] Test</Text></Box>
            <Box flexShrink={0}><Text color="gray">[d] Delete</Text></Box>
            <Box flexShrink={0}><Text color="gray">[Esc] Close</Text></Box>
          </>
        )}
      </Box>
    </Box>
  );
};
