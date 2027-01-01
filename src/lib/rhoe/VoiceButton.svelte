<script lang="ts">
	import { onDestroy } from 'svelte';
	import Mic from '@lucide/svelte/icons/mic';
	import Square from '@lucide/svelte/icons/square';
	import { recordVoice, type Media } from './capture';
	import { useUi } from './msgs';

	let { onVoice, onProblem, disabled = false, size = 20, recording = $bindable(false) }: { onVoice: (m: Media) => void; onProblem: (text: string) => void; disabled?: boolean; size?: number; recording?: boolean } = $props();
	const ui = useUi();
	let rec: Awaited<ReturnType<typeof recordVoice>> | null = null;
	let starting = false;
	let gone = false;

	async function toggle() {
		if (rec) return rec.stop();
		if (starting) return;
		starting = true;
		try {
			const r = await recordVoice();
			if (gone) return r.cancel();
			rec = r;
			recording = true;
			const media = await r.result;
			if (gone) return;
			if (media) onVoice(media);
			else onProblem(ui().t.micShort);
		} catch {
			if (!gone) onProblem(ui().t.micDenied);
		} finally {
			rec = null;
			starting = false;
			recording = false;
		}
	}
	onDestroy(() => {
		gone = true;
		rec?.cancel();
	});
</script>

<button type="button" class="rh-btn square" class:rec={recording} onclick={toggle} {disabled} aria-label={recording ? ui().t.stop : ui().t.voice} title={recording ? ui().t.stop : ui().t.voice}>
	{#if recording}<Square size={size - 4} fill="currentColor" />{:else}<Mic {size} strokeWidth={size > 20 ? 1.6 : 2} />{/if}
</button>

<style>
	.rec { color: var(--bad-text); box-shadow: 0 0 0 2px var(--bad-text); }
</style>
