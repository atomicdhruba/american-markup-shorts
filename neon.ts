import { defineConfig } from "@neon/config/v1";

export default defineConfig({
  // Automated headless Shorts pipeline (no end-user Neon Auth needed)
  auth: false,
  // Branch policy: protect production and auto-expire ephemeral dev branches
  branch: (branch) => {
    if (branch.isDefault) {
      return {
        postgres: {
          computeSettings: {
            autoscalingLimitMinCu: 0.25,
            autoscalingLimitMaxCu: 2,
          },
        },
      };
    }
    if (!branch.exists) {
      return {
        ttl: "7d",
        postgres: {
          computeSettings: {
            autoscalingLimitMinCu: 0.25,
            autoscalingLimitMaxCu: 1,
          },
        },
      };
    }
    return {};
  },
});
