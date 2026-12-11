<script lang="ts">
	import PublicPageLayout from './PublicPageLayout.svelte';
	import {
		INTENT_FACTS,
		buildFaqJsonLdTag,
		buildIntentAuthUrl,
		getIntentCostExample,
		getIntentRateRows,
		getRelatedIntentPages
	} from '$lib/utils/airis/intent_pages';
	import type { IntentPage } from '$lib/utils/airis/intent_pages';
	import { trackEvent } from '$lib/utils/analytics';

	export let page: IntentPage;

	$: authUrl = buildIntentAuthUrl(page.slug);
	$: rateRows = getIntentRateRows(page);
	$: costExample = getIntentCostExample(page);
	$: relatedPages = getRelatedIntentPages(page.slug);
	$: faqJsonLdTag = buildFaqJsonLdTag(page);

	// The link itself does the navigation, so the page works without JavaScript.
	const handleCta = (placement: string): void => {
		trackEvent('landing_cta_open', { source: `intent_${page.slug}_${placement}` });
	};
</script>

<svelte:head>
	<!-- eslint-disable-next-line svelte/no-at-html-tags -- built from our own static page data -->
	{@html faqJsonLdTag}
</svelte:head>

<PublicPageLayout title={page.title} description={page.description} breadcrumbLabel={page.navLabel}>
	<section class="airis-public-simple-hero">
		<div class="container mx-auto px-4 py-14 md:py-20">
			<div class="max-w-3xl">
				<p class="airis-public-eyebrow">{page.eyebrow}</p>
				<h1 class="airis-public-display intent-title mt-5">{page.h1}</h1>
				<p class="airis-public-lead mt-6">{page.lead}</p>
				<a
					class="airis-public-btn-primary mt-8 inline-flex min-h-11 items-center justify-center rounded-xl px-6 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4"
					href={authUrl}
					data-intent-cta="primary"
					on:click={() => handleCta('hero')}
				>
					{page.ctaLabel}
				</a>
				<p class="mt-4 text-sm text-[var(--airis-muted)]">{page.ctaNote}</p>
			</div>
		</div>
	</section>

	<section id="about" class="airis-public-section">
		<div class="container mx-auto px-4">
			<div class="max-w-3xl">
				<h2 class="airis-public-section-title">{page.about.title}</h2>
				<div class="intent-prose mt-6">
					{#each page.about.paragraphs as paragraph}
						<p>{paragraph}</p>
					{/each}
				</div>
			</div>
		</div>
	</section>

	<section id="start" class="airis-public-section airis-public-section-muted">
		<div class="container mx-auto px-4">
			<h2 class="airis-public-section-title max-w-3xl">{page.start.title}</h2>
			<ol class="mt-10 grid gap-5 md:grid-cols-3">
				{#each page.start.steps as step, index}
					<li class="airis-public-step">
						<span>{String(index + 1).padStart(2, '0')}</span>
						<h3>{step.title}</h3>
						<p>{step.text}</p>
					</li>
				{/each}
			</ol>
		</div>
	</section>

	<section id="cost" class="airis-public-section">
		<div class="container mx-auto px-4">
			<div class="max-w-3xl">
				<h2 class="airis-public-section-title">{page.cost.title}</h2>
				<div class="intent-prose mt-6">
					{#each page.cost.paragraphs as paragraph}
						<p>{paragraph}</p>
					{/each}
				</div>
				<div class="airis-public-card mt-8 overflow-x-auto p-6">
					<table class="intent-rates w-full text-left text-sm">
						<caption>
							Ставки Airis на {INTENT_FACTS.ratesCheckedAt}, ₽ за 1000 токенов
						</caption>
						<thead>
							<tr>
								<th scope="col">Модель</th>
								<th scope="col">Запрос</th>
								<th scope="col">Ответ</th>
							</tr>
						</thead>
						<tbody>
							{#each rateRows as row}
								<tr>
									<th scope="row">{row.model}</th>
									<td>{row.request} ₽</td>
									<td>{row.reply} ₽</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
				<div class="intent-prose mt-6">
					<p>{costExample}</p>
					<p>
						Минимальное пополнение баланса — {INTENT_FACTS.minTopUpRub} ₽. Ставки могут меняться: действующие
						цены всех моделей и примерный расчёт — на
						<a href="/pricing">странице тарифов</a>.
					</p>
				</div>
			</div>
		</div>
	</section>

	<section id="free" class="airis-public-section airis-public-section-muted">
		<div class="container mx-auto px-4">
			<div class="max-w-3xl">
				<h2 class="airis-public-section-title">{page.free.title}</h2>
				<div class="intent-prose mt-6">
					{#each page.free.paragraphs as paragraph}
						<p>{paragraph}</p>
					{/each}
				</div>
				<div class="mt-6 flex flex-wrap gap-x-6 gap-y-2">
					<a class="airis-public-text-button inline-flex min-h-11 items-center" href="/pricing"
						>Тарифы и бесплатный лимит <span aria-hidden="true">&nbsp;→</span></a
					>
					<a class="airis-public-text-button inline-flex min-h-11 items-center" href="/guide"
						>Руководство с примерами <span aria-hidden="true">&nbsp;→</span></a
					>
				</div>
			</div>
		</div>
	</section>

	<section id="limits" class="airis-public-section">
		<div class="container mx-auto px-4">
			<div class="max-w-3xl">
				<h2 class="airis-public-section-title">{page.limits.title}</h2>
				<ul class="intent-list mt-6">
					{#each page.limits.items as item}
						<li>{item}</li>
					{/each}
				</ul>
				<a class="airis-public-text-button mt-6 inline-flex min-h-11 items-center" href="/privacy"
					>Политика конфиденциальности <span aria-hidden="true">&nbsp;→</span></a
				>
			</div>
		</div>
	</section>

	<section id="faq" class="airis-public-section airis-public-section-muted">
		<div class="container mx-auto px-4">
			<div class="max-w-3xl">
				<h2 class="airis-public-section-title">{page.faqTitle}</h2>
				<div class="mt-6 divide-y divide-white/10">
					{#each page.faq as item, index}
						<details class="airis-public-details" open={index === 0}>
							<summary>{item.question}</summary>
							<p>{item.answer}</p>
						</details>
					{/each}
				</div>
				<a
					class="airis-public-text-button mt-8 inline-flex min-h-11 items-center"
					href={authUrl}
					data-intent-cta="closing"
					on:click={() => handleCta('closing')}
					>{page.ctaLabel} <span aria-hidden="true">&nbsp;→</span></a
				>
			</div>
		</div>
	</section>

	<nav class="airis-public-section" aria-label="Другие страницы о моделях и задачах">
		<div class="container mx-auto px-4">
			<p class="airis-public-eyebrow">Читайте также</p>
			<ul class="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
				{#each relatedPages as related}
					<li>
						<a class="airis-public-card intent-related block h-full p-5" href={`/${related.slug}`}>
							<span class="intent-related__label">{related.navLabel}</span>
							<span class="intent-related__hint">{related.linkHint}</span>
						</a>
					</li>
				{/each}
				<li>
					<a class="airis-public-card intent-related block h-full p-5" href="/features">
						<span class="intent-related__label">Возможности</span>
						<span class="intent-related__hint">Готовые задачи и список доступных моделей</span>
					</a>
				</li>
			</ul>
		</div>
	</nav>
</PublicPageLayout>

<style>
	/* The shared display style is sized for three-word headlines; intent headlines are longer. */
	.intent-title {
		max-width: 22ch;
		font-size: clamp(2.1rem, 4.2vw, 3.6rem);
		line-height: 1.04;
		text-wrap: balance;
	}

	.intent-prose p {
		color: var(--airis-muted-strong);
		font-size: 1.02rem;
		line-height: 1.7;
	}

	.intent-prose p + p {
		margin-top: 1rem;
	}

	.intent-prose a {
		color: #cbbaff;
		text-decoration: underline;
	}

	.intent-prose a:hover {
		color: #ffffff;
	}

	.intent-list {
		display: grid;
		gap: 0.9rem;
	}

	.intent-list li {
		position: relative;
		padding-left: 1.25rem;
		color: var(--airis-muted-strong);
		line-height: 1.65;
	}

	.intent-list li::before {
		content: '';
		position: absolute;
		top: 0.7em;
		left: 0;
		width: 0.4rem;
		height: 0.4rem;
		border-radius: 999px;
		background: #ad93fc;
	}

	.intent-rates caption {
		padding-bottom: 0.9rem;
		color: var(--airis-ink);
		font-weight: 650;
		text-align: left;
	}

	.intent-rates th,
	.intent-rates td {
		padding: 0.6rem 0.75rem 0.6rem 0;
		white-space: nowrap;
	}

	.intent-rates thead th {
		color: var(--airis-muted);
		font-size: 0.78rem;
		font-weight: 600;
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	.intent-rates tbody tr {
		border-top: 1px solid var(--airis-line);
	}

	.intent-rates tbody th {
		color: var(--airis-ink);
		font-weight: 600;
	}

	.intent-rates tbody td {
		color: var(--airis-muted-strong);
		font-variant-numeric: tabular-nums;
	}

	.intent-related {
		transition:
			border-color 160ms ease,
			transform 160ms ease;
	}

	.intent-related:hover {
		border-color: #ad93fc;
		transform: translateY(-1px);
	}

	.intent-related__label {
		display: block;
		color: var(--airis-ink);
		font-size: 1.05rem;
		font-weight: 700;
	}

	.intent-related__hint {
		display: block;
		margin-top: 0.4rem;
		color: var(--airis-muted);
		font-size: 0.9rem;
		line-height: 1.5;
	}

	@media (prefers-reduced-motion: reduce) {
		.intent-related {
			transition: none;
		}

		.intent-related:hover {
			transform: none;
		}
	}
</style>
