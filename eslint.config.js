import eslint from "@eslint/js";
import { defineConfig } from "eslint/config";
import prettier from "eslint-config-prettier";
import reactHooks from "eslint-plugin-react-hooks";
import simpleImportSort from "eslint-plugin-simple-import-sort";
import unicorn from "eslint-plugin-unicorn";
import globals from "globals";
import tseslint from "typescript-eslint";

const namingConvention = [
    { selector: "default", format: ["camelCase"] },
    {
        selector: "variable",
        format: ["camelCase", "UPPER_CASE"],
        leadingUnderscore: "allow",
    },
    {
        selector: "parameter",
        format: ["camelCase"],
        leadingUnderscore: "allow",
    },
    { selector: "typeLike", format: ["PascalCase"] },
    { selector: "enumMember", format: ["PascalCase", "UPPER_CASE"] },
    { selector: "objectLiteralProperty", format: null },
    { selector: "typeProperty", format: null },
    { selector: "import", format: null },
];

export default defineConfig(
    {
        ignores: ["**/dist/**", "**/coverage/**", "**/node_modules/**", ".data/"],
    },
    eslint.configs.recommended,
    tseslint.configs.strictTypeChecked,
    tseslint.configs.stylisticTypeChecked,
    {
        languageOptions: {
            globals: globals.node,
            parserOptions: {
                projectService: true,
                tsconfigRootDir: import.meta.dirname,
            },
        },
        plugins: { unicorn, "simple-import-sort": simpleImportSort },
        rules: {
            "simple-import-sort/imports": "error",
            "simple-import-sort/exports": "error",
            "unicorn/filename-case": ["error", { case: "kebabCase" }],
            "no-restricted-exports": [
                "error",
                { restrictDefaultExports: { direct: true, named: true, defaultFrom: true } },
            ],
            "@typescript-eslint/naming-convention": ["error", ...namingConvention],
        },
    },
    {
        files: ["**/*.config.js", "**/*.config.ts"],
        rules: { "no-restricted-exports": "off" },
    },
    {
        files: ["apps/web/**"],
        extends: [reactHooks.configs.flat.recommended],
        languageOptions: { globals: globals.browser },
        rules: {
            // React components are PascalCase functions.
            "@typescript-eslint/naming-convention": [
                "error",
                ...namingConvention,
                { selector: "function", format: ["camelCase", "PascalCase"] },
            ],
        },
    },
    prettier,
);
