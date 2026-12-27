<script lang="ts">
import type { AnnotationRendererProps } from '@embedpdf/svelte/annotation';

const _: AnnotationRendererProps = $props();
</script>

<!-- Slightly see-through until it's saved, so people can check what they cover. -->
<div class="size-full bg-black/85"></div>
