<script lang="ts">
	import { shrinkPhoto } from './capture';
	import LogSheet from './LogSheet.svelte';
	import { clock } from './msgs';
	import { queue } from './queue.svelte';

	/** Dodawanie jedzenia do wybranego dnia, razem z aparatem. */
	let { day, today, onClose }: { day: string; today: string; onClose: () => void } = $props();
	let camera: HTMLInputElement;
	async function onPhoto(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		const date = day;
		if (!file) return;
		onClose();
		await queue.add({ text: '', image: await shrinkPhoto(file), date, time: date === today ? clock() : null });
	}
</script>

<input bind:this={camera} type="file" accept="image/*" capture="environment" hidden onchange={onPhoto} />
<LogSheet {day} {today} {onClose} onCamera={() => camera.click()} />
