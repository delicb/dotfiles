import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { stripTypeScriptTypes } from "node:module";
import { homedir } from "node:os";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const helium = "/Applications/Helium.app/Contents/MacOS/Helium";
const personalUrl = "https://linear.app/n-sfw/issue/TES-84/example";
const desktopCommand = "open 'linear://n-sfw/issue/TES-84/example'";

globalThis.finicky = {
    getModifierKeys: () => ({ shift: false, option: false }),
    getSystemInfo: () => ({ name: "zaphod", localizedName: "zaphod" }),
};

function render(target, includeLinear) {
    return execFileSync("chezmoi", [
        "--source", root,
        "--override-data", JSON.stringify({ personal: true, include_Linear: includeLinear, ephemeral: false }),
        "cat", `${homedir()}/${target}`,
    ], { encoding: "utf8" });
}

async function configFor(includeLinear, desktopEnabled = true) {
    let source = render(".finicky.ts", includeLinear);
    if (!desktopEnabled) {
        const toggle = "const OPEN_LINEAR_IN_DESKTOP_APP = true;";
        assert.ok(source.includes(toggle), "Desktop routing must remain configurable");
        source = source.replace(toggle, "const OPEN_LINEAR_IN_DESKTOP_APP = false;");
    }
    const code = stripTypeScriptTypes(source);
    return (await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`)).default;
}

function resolve(config, href, modifiers = {}) {
    globalThis.finicky.getModifierKeys = () => ({ shift: false, option: false, ...modifiers });
    let url = new URL(href);
    const options = { opener: null };
    const matches = (matcher) => {
        if (Array.isArray(matcher)) return matcher.some(matches);
        if (typeof matcher === "function") return matcher(url, options);
        if (matcher instanceof RegExp) return matcher.test(url.href);
        throw new Error(`Unsupported matcher: ${matcher}`);
    };
    for (const rule of config.rewrite ?? []) {
        if (matches(rule.match)) {
            url = new URL(typeof rule.url === "function" ? rule.url(url, options) : rule.url);
        }
    }
    const browser = config.handlers?.find((handler) => matches(handler.match))?.browser ?? config.defaultBrowser;
    return typeof browser === "function" ? browser(url, options) : browser;
}

const shell = (command) => ({ name: "/bin/sh", appType: "path", args: ["-c", command] });
const profile = (name, url) => shell(`'${helium}' --profile-directory='${name}' '${url}'`);

test("personal routing keeps Helium and n-sfw desktop support without work settings", async () => {
    const config = await configFor(false);
    const ordinaryUrl = "https://example.com/";
    assert.deepEqual(resolve(config, ordinaryUrl), profile("Default", ordinaryUrl));
    assert.deepEqual(resolve(config, personalUrl), shell(desktopCommand));
    assert.deepEqual(
        resolve(config, "https://linear.review/n-sfw/review/123?tab=files"),
        shell("open 'linear://linear.app/review/n-sfw/review/123?tab=files'"),
    );
    for (const work of [false, true]) {
        const browserOnly = await configFor(work, false);
        assert.deepEqual(resolve(browserOnly, personalUrl), profile("Default", personalUrl));
    }
});

test("work routes apply only when Linear work settings are enabled", async () => {
    for (const work of [false, true]) {
        const config = await configFor(work);
        for (const href of ["https://dash.cloudflare.com/", "http://localhost:8787/"]) {
            assert.deepEqual(resolve(config, href), profile(work ? "Profile 1" : "Default", href));
        }
        const workUrl = "https://linear.app/linear/issue/LIN-123";
        assert.deepEqual(
            resolve(config, workUrl),
            work ? shell("open 'linear://linear/issue/LIN-123'") : profile("Default", workUrl),
        );
        assert.deepEqual(resolve(config, personalUrl), shell(desktopCommand));
        const browserOnly = await configFor(work, false);
        assert.deepEqual(resolve(browserOnly, workUrl), profile(work ? "Profile 1" : "Default", workUrl));
    }
});

test("Shift bypasses desktop routing but Option selects work only when enabled", async () => {
    for (const work of [false, true]) {
        const config = await configFor(work);
        assert.deepEqual(resolve(config, personalUrl, { shift: true }), profile("Default", personalUrl));
        assert.deepEqual(
            resolve(config, personalUrl, { option: true }),
            work ? profile("Profile 1", personalUrl) : shell(desktopCommand),
        );
    }
});

test("personal Mise retains pnpm, Bun, and Terraform without work-only tools", () => {
    for (const work of [false, true]) {
        const config = render(".config/mise/config.toml", work);
        assert.match(config, /^"npm:pnpm" = "latest"$/m);
        assert.match(config, /^bun = \["latest", "1\.3\.13"\]$/m);
        assert.match(config, /^terraform = "latest"$/m);
        assert.match(config, work ? /^node = "24\.16\.0"$/m : /^node = "latest"$/m);
        for (const declaration of [
            '"npm:@opencode-ai/cli" = "next"',
            '"npm:zapier-platform-cli" = "latest"',
            'rust = "1.92.0"',
        ]) {
            assert.equal(config.includes(declaration), work, declaration);
        }
    }
});
