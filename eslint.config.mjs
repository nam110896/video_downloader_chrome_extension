import globals from "globals";
export default [
  {
    files: ["extension/*.js"],
    languageOptions: {
      sourceType: "script",
      ecmaVersion: 2023,
      globals: {
        ...globals.browser,
        ...globals.serviceworker,
        chrome: "readonly",
        ...Object.fromEntries(
          "labels messages describe problem active transition isSub stream identity parseMedia toSrt checkVideo readSource S serialize flush clearTab warn pending badge fingerprint storageFailure reportResponse diagnostic expireTrace urls onResponse L jobFor taskReport addStep closeSteps safeFields whole chromeFailure PLACES REASONS PROVIDERS providerOf adapterFor linesOf Suggest openGuide exportReport opened trackKind languageTag languageName TRACK_KINDS SUB_FORMATS convertTrack publicAddress publicIP itemTrack trackReport exportReport audioChoices qualityName scanPlayers setupPanel $ bind add request tab notify sync Live bestVariant readCodecs NAMES linesOf driveMedia driveChoices parsePlayback withoutParts mediaTag TAG_PARTS inParts saveTxt fileAddress soundFor startPair httpCode refused pastExpiry MIMES MANIFESTS BACKENDS ADVICE failureFacts driveAddress startDrive stopTransfer collectLinks transfers ports update step movieTitle syncDownload sendNative companionProblem companionJoins turboStats trackStates batchFor flushAll merge driveFileId bestDriveQuality bestDriveChoice"
            .split(" ")
            .map((k) => [k, "readonly"]),
        ),
      },
    },
    rules: {
      "no-undef": "error",
      "no-empty": "error",
      "no-eval": "error",
      "no-dupe-keys": "error",
      "no-dupe-args": "error",
      "no-unreachable": "error",
      "no-constant-condition": "error",
      "no-redeclare": ["error", { builtinGlobals: false }],
      "no-implied-eval": "error",
      "no-new-func": "error",
    },
  },
];
