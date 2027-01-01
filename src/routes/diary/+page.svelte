<script lang="ts">
	import Diary from '../../lib/rhoe/Diary.svelte';
	let { data } = $props();
</script>

<svelte:head><title>FitDrift — Dziennik</title></svelte:head>
<Diary {data} />
