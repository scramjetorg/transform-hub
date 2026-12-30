import { loadConfig, sthOutboundVerser2ConfigSchema, sthOutboundVerser2Options, z } from "@scramjet/config";
import { STHConfiguration } from "@scramjet/api-types";

export function loadVerser2StartupConfig(
    defaults: STHConfiguration["verser2"],
    configFilePath: string | undefined,
    env: Record<string, string | undefined>,
    cli: Record<string, unknown>
) {
    const loaded = loadConfig<{ verser2: STHConfiguration["verser2"] }>({
        schema: z.object({ verser2: sthOutboundVerser2ConfigSchema }).passthrough() as z.ZodType<{ verser2: STHConfiguration["verser2"] }>,
        defaults: { verser2: defaults },
        configFilePath,
        env,
        cli,
        options: sthOutboundVerser2Options
    });
    const fileVerser2 = loaded.fileConfig.verser2 as { hostUrl?: unknown } | undefined;
    return {
        verser2: loaded.config.verser2,
        fileConfig: loaded.fileConfig,
        verser2HostUrlExplicit: fileVerser2?.hostUrl !== undefined || env.SCRAMJET_VERSER2_HOST_URL !== undefined || cli.verser2HostUrl !== undefined
    };
}
