<script lang="ts">
	import { intentPages } from '$lib/utils/airis/intent_pages';

	export let eyebrow: string = 'Модели и задачи';
	export let title: string = 'Подробнее о моделях и задачах';
</script>

<!-- Colours are set here, not inherited: /welcome and the other public pages use different scopes. -->
<section class="intent-links" aria-labelledby="intent-links-title">
	<div class="intent-links__shell">
		<p class="intent-links__eyebrow">{eyebrow}</p>
		<h2 id="intent-links-title">{title}</h2>
		<ul>
			{#each intentPages as page}
				<li>
					<a href={`/${page.slug}`}>
						<span class="intent-links__label">{page.navLabel}</span>
						<span class="intent-links__hint">{page.linkHint}</span>
					</a>
				</li>
			{/each}
		</ul>
	</div>
</section>

<style>
	.intent-links {
		padding-block: clamp(4.5rem, 9vw, 8rem);
		color: #f8f6ff;
	}

	.intent-links__shell {
		width: min(1180px, calc(100% - 48px));
		margin-inline: auto;
	}

	.intent-links__eyebrow {
		margin: 0;
		color: #c4b5fd;
		font-size: 0.74rem;
		font-weight: 700;
		letter-spacing: 0.16em;
		text-transform: uppercase;
	}

	h2 {
		margin: 1rem 0 0;
		max-width: 20ch;
		color: #f8f6ff;
		font-size: clamp(1.9rem, 3vw, 3rem);
		font-weight: 700;
		letter-spacing: -0.04em;
		line-height: 1.05;
	}

	ul {
		display: grid;
		gap: 1rem;
		margin: 2.25rem 0 0;
		padding: 0;
		list-style: none;
	}

	@media (min-width: 640px) {
		ul {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}

	@media (min-width: 1024px) {
		ul {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}

	a {
		display: block;
		height: 100%;
		border: 1px solid rgb(255 255 255 / 0.13);
		border-radius: 1.25rem;
		background: rgb(33 26 61 / 0.76);
		padding: 1.25rem;
		text-decoration: none;
		transition:
			border-color 160ms ease,
			transform 160ms ease;
	}

	a:hover {
		border-color: #ad93fc;
		transform: translateY(-1px);
	}

	a:focus-visible {
		outline: 2px solid #ad93fc;
		outline-offset: 3px;
	}

	.intent-links__label {
		display: block;
		color: #f8f6ff;
		font-size: 1.05rem;
		font-weight: 700;
	}

	.intent-links__hint {
		display: block;
		margin-top: 0.4rem;
		color: #c4bddc;
		font-size: 0.9rem;
		line-height: 1.5;
	}

	@media (prefers-reduced-motion: reduce) {
		a {
			transition: none;
		}

		a:hover {
			transform: none;
		}
	}
</style>
