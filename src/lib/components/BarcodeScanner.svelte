<script lang="ts">
	import { onMount } from 'svelte';

	let { onScan, onClose }: {
		onScan: (code: string) => void;
		onClose: () => void;
	} = $props();

	let videoEl: HTMLVideoElement | null = null;
	let error = $state('');
	let ready = $state(false);
	let controls: { stop: () => void } | null = null;
	// kod bywa odczytany, a okno zamknięte, zanim decodeFromConstraints odda sterowanie kamerą
	let done = false;

	onMount(() => {
		start();
		return () => {
			done = true;
			controls?.stop();
		};
	});

	async function start() {
		if (!videoEl) return;
		try {
			const { BrowserMultiFormatReader } = await import('@zxing/browser');
			const reader = new BrowserMultiFormatReader();
			controls = await reader.decodeFromConstraints(
				{ video: { facingMode: { ideal: 'environment' } }, audio: false },
				videoEl,
				(result) => {
					if (result && !done) {
						done = true;
						const code = result.getText();
						controls?.stop();
						onScan(code);
					}
				}
			);
			if (done) controls.stop();
			ready = true;
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}
</script>

<div class="scanner">
	<video bind:this={videoEl} muted playsinline></video>
	{#if !ready && !error}
		<p class="muted">Uruchamianie kamery…</p>
	{/if}
	{#if error}
		<p class="error">Błąd kamery: {error}</p>
	{/if}
	<div class="actions">
		<button onclick={onClose}>✕ Anuluj</button>
	</div>
</div>

<style>
	.scanner {
		position: fixed;
		inset: 0;
		background: rgba(0, 0, 0, 0.85);
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		z-index: 100;
		gap: 1rem;
		padding: 1rem;
	}
	video {
		width: min(90vw, 480px);
		border-radius: 12px;
		background: #000;
	}
	.actions button {
		background: #3a4459;
		border: 1px solid #4a5568;
		color: #e6e8ec;
		border-radius: 8px;
		padding: 0.6rem 1.25rem;
		font-size: 1rem;
		cursor: pointer;
	}
	.error { color: #f87171; }
	.muted { color: #8a8f98; }
</style>
