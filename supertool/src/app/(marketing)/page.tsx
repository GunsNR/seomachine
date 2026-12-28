import Link from 'next/link';
import { ArrowRight, BarChart3, Bot, Link2, Target } from 'lucide-react';
import { CtaBand } from '@/components/marketing/CtaBand';
import { Faq } from '@/components/marketing/Faq';
import { Hero } from '@/components/marketing/Hero';
import { PricingTable } from '@/components/marketing/PricingTable';
import { ProcessSteps } from '@/components/marketing/ProcessSteps';
import { Section, SectionHeading } from '@/components/marketing/Section';
import { ServiceGrid } from '@/components/marketing/ServiceGrid';
import { StatBar } from '@/components/marketing/StatBar';
import { JsonLd } from '@/components/JsonLd';
import { FAQS } from '@/content/site';
import { marketingClaim } from '@/lib/capabilities';
import { faqSchema, pageMetadata, softwareApplicationSchema } from '@/lib/metadata';

export const metadata = pageMetadata({
  title: 'AI Search Visibility & SEO Platform',
  // Generated from the capability registry: the previous free-text description
  // claimed Google AI Mode tracking, content generation and lead attribution,
  // none of which is sellable.
  description: `${marketingClaim('site_audit')} ${marketingClaim('content_briefs')}`,
  path: '/',
  keywords: [
    'AI search visibility', 'generative engine optimization', 'GEO platform',
    'AI SEO tool', 'ChatGPT citation tracking', 'answer engine optimization',
    'AI visibility tracker', 'WordPress SEO plugin',
  ],
});

const DIFFERENTIATORS = [
  {
    icon: Bot,
    title: 'Provenance on every number',
    body: 'Each figure says where it came from: measured, part-modelled or estimated. A provider that fails is recorded as a failure, not quietly replaced with a plausible answer — so a run with gaps reads as a run with gaps.',
  },
  {
    icon: Target,
    title: 'Scoring that names the fix',
    body: 'A nine-signal heuristic that says which claims need a source, which sentences no model can quote, which heading should have been a question. A checklist, not a prediction — it has not been validated against outcomes.',
  },
  {
    icon: Link2,
    title: 'Publishing that does not fight your stack',
    body: 'A WordPress plugin that writes through Yoast or Rank Math rather than replacing them, publishes native blocks, and ships optional Elementor templates. Tested against a stubbed REST API — not yet against a live install.',
  },
  {
    icon: BarChart3,
    title: 'Evidence you can show a client',
    body: 'Every check keeps the answer excerpt, the source list and the timestamp. When a number moves you can read exactly why, and put the actual answer in front of someone.',
  },
];

export default function HomePage() {
  return (
    <>
      {/*
        The aggregateRating that used to sit here claimed 4.9 stars from 384
        reviews. There were no reviews. Emitting a fabricated rating as
        structured data is a Google policy violation as well as a lie, so the
        rating is gone rather than adjusted — offers and FAQs remain because
        both are true.
      */}
      <JsonLd
        data={[
          softwareApplicationSchema({ lowPrice: 65, highPrice: 749 }),
          faqSchema(FAQS.map((f) => ({ q: f.q, a: f.a }))),
        ]}
      />

      <Hero />
      <StatBar />

      {/* The problem framing — why a rank tracker alone now under-reports. */}
      <Section>
        <div className="grid items-center gap-14 lg:grid-cols-2">
          <div>
            <p className="eyebrow">The blind spot</p>
            <h2 className="mt-4 text-display-lg text-balance">
              Your rank tracker says you are fine. Your pipeline disagrees.
            </h2>
            <div className="prose-body mt-6 space-y-4">
              <p>
                When a buyer asks ChatGPT which vendor to use, there is no position one. There is a
                paragraph naming three companies and citing four sources. You are either in that
                paragraph or you are invisible — and no rank tracker built for ten blue links will
                ever tell you which.
              </p>
              <p>
                That conversation is invisible to every tool built for ten blue links. Impressions
                look flat, positions look stable, and you have no way to tell whether an assistant
                is recommending a competitor on your highest-intent questions.
              </p>
              <p className="font-semibold text-ink">
                SuperTool makes that conversation measurable — on a fixed prompt set, on a schedule,
                with the coverage of every run stated next to the result.
              </p>
            </div>
            <Link href="/platform/ai-visibility" className="btn btn-md btn-primary mt-8">
              See how tracking works
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>

          <div className="grid gap-5 sm:grid-cols-2">
            {DIFFERENTIATORS.map((d) => (
              <div key={d.title} className="card card-hover p-6">
                <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-brand-light text-brand">
                  <d.icon className="h-5.5 w-5.5" aria-hidden="true" />
                </span>
                <h3 className="mt-4 font-heading text-[1.05rem] font-bold text-ink">{d.title}</h3>
                <p className="mt-2 text-[0.875rem] leading-[1.7] text-body">{d.body}</p>
              </div>
            ))}
          </div>
        </div>
      </Section>

      <ServiceGrid />
      <ProcessSteps />

      <Section className="bg-surface-alt" id="pricing">
        <SectionHeading
          eyebrow="Pricing"
          title="Priced for the channel it replaces"
          sub="Answer-engine measurement, a site audit, keyword research, briefs and WordPress publishing in one place. Fourteen days free on every plan."
        />
        <div className="mt-12">
          <PricingTable />
        </div>
      </Section>

      <Section>
        <SectionHeading eyebrow="Questions" title="Everything teams ask before they switch" />
        <div className="mt-12">
          <Faq items={FAQS} />
        </div>
      </Section>

      <CtaBand />
    </>
  );
}
