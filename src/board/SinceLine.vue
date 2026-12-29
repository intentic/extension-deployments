<!-- Since when, in a column of its own: a rocket and "3h ago" for a deploy, a clock and "up 3d" for one that has simply been
     running, a square and "2d ago" for one that is down. The glyph is the verb, so what is left to read is the time. The
     exact moment, the commit and what put it there are on the hover card: the commit stood here as a column of hex until
     2026-12-29, which nobody reads a list by. -->
<script setup lang="ts">
import { formatTimestamp, Icon, type IconName } from "@intentic/extension-ui";
import { computed } from "vue";
import type { Since } from "../stackWords";

const { since } = defineProps<{ since: Since }>();

const GLYPH: Record<Since[`kind`], IconName> = { deploying: `spinner`, deployed: `deployments`, up: `clock`, stopped: `stop` };
const TITLE: Record<Since[`kind`], string> = { deploying: `Deploying`, deployed: `Deployed`, up: `Running since`, stopped: `Stopped` };
const card = computed(() =>
    since.at === undefined && since.commit === undefined
        ? undefined
        : {
              title: TITLE[since.kind],
              rows: [
                  ...(since.at === undefined ? [] : [{ label: `At`, value: formatTimestamp(since.at) }]),
                  ...(since.by === undefined ? [] : [{ label: `By`, value: since.by }]),
                  ...(since.commit === undefined ? [] : [{ label: `Commit`, value: since.commit }]),
              ],
          },
);
</script>

<template>
    <span class="inline-flex items-center gap-1.5 whitespace-nowrap text-muted" v-tooltip.top="card">
        <Icon :name="GLYPH[since.kind]" :spin="since.kind === `deploying`" class="shrink-0 text-xs text-subtle" aria-hidden="true" />
        <span aria-hidden="true">{{ since.words }}</span>
        <span class="sr-only">{{ since.said }}</span>
    </span>
</template>
