import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { atLeast } from "@/lib/auth/tiers";
import { db } from "@/lib/db";
import { getProjectDetail, listProjectOptions } from "@/lib/queries";
import { relativeTime } from "@/lib/format";
import { actorOwnsRepo, loadForgeLogins } from "@/lib/services/mutations";
import { slugSchema } from "@/lib/validation/schemas";
import { getViewer } from "@/lib/viewer";
import { ForkLineageTree } from "@/components/bento/ForkLineageTree";
import { AiTag, MetricBar, SecurityShield, SentimentPill, TypePill } from "@/components/bento/Pills";
import { TestimonialWall } from "@/components/bento/TestimonialWall";
import { HelpLink } from "@/components/HelpLink";
import { CheckIcon } from "@/components/icons";
import { AiReportForm } from "@/components/project/AiReportForm";
import { ClaimProject } from "@/components/project/ClaimProject";
import { LinkForkParent } from "@/components/project/LinkForkParent";
import { OsBreakdownBar } from "@/components/project/OsBreakdownBar";
import { PublishReleaseForm } from "@/components/project/PublishReleaseForm";
import { ReleasePanel } from "@/components/project/ReleasePanel";
import { ReviewForm, SecurityReportForm } from "@/components/project/ReviewForms";
import { ScoreHistoryPanel } from "@/components/project/ScoreHistoryPanel";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ slug: string }> };

async function load(slugParam: string, viewerId?: string) {
  const slug = slugSchema.safeParse(slugParam);
  if (!slug.success) return null;
  return getProjectDetail(slug.data, viewerId);
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const detail = await load((await params).slug);
  if (!detail) return { title: "Project not found" };
  return { title: detail.project.name, description: detail.project.summary };
}

function SourceSignal({ on, label }: { on: boolean; label: string }) {
  return (
    <span className={`pill ${on ? "bg-safe text-ink" : "bg-card/10 text-card/60 line-through"}`}>
      {on && <CheckIcon size={11} />} {label}
    </span>
  );
}

export default async function ProjectPage({ params }: Params) {
  const viewer = await getViewer();
  const detail = await load((await params).slug, viewer?.id);
  if (!detail) notFound();
  const { project, releases, reviews, lineage, history } = detail;

  const canLinkFork = viewer ? atLeast(viewer.tier, "tier_2_developer") : false;
  const forkOptions = canLinkFork ? await listProjectOptions() : [];
  const releaseOptions = releases.map(({ id, versionTag, isLatest }) => ({ id, versionTag, isLatest }));
  let canClaim = false;
  if (viewer && !project.maintainerUserId && project.repoUrl) {
    canClaim = actorOwnsRepo({ forgeLogins: await loadForgeLogins(db(), viewer.id) }, project.repoUrl);
  }

  return (
    <main className="mx-auto grid w-full max-w-7xl grid-cols-1 gap-4 px-4 py-6 sm:px-6 lg:grid-cols-6">
      <section className="tile-dark flex flex-col gap-4 p-6 sm:p-8 lg:col-span-4">
        <div className="flex flex-wrap items-center gap-2">
          <TypePill type={project.type} dark />
          <SentimentPill badge={project.sentiment} />
          <SecurityShield sti={project.sti} size="lg" />
          <HelpLink id="security-shield" label="What does the shield number mean?" dark />
          {project.aiAssisted && project.aiAssistedSource && <AiTag source={project.aiAssistedSource} />}
        </div>
        <div>
          <h1 className="text-3xl font-black tracking-tight sm:text-4xl">{project.name}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-card/70">
            <span>
              {project.gameTitle} · {project.gamePlatform}
              {project.gameReleaseYear ? ` · ${project.gameReleaseYear}` : ""}
            </span>
            {project.gameVersion && (
              <span className="pill bg-card/10 normal-case tracking-normal text-card" title="Targeted game version">
                Targets: {project.gameVersion}
              </span>
            )}
          </p>
        </div>
        <p className="max-w-2xl text-card/80">{project.summary}</p>
        <div className="flex flex-wrap gap-1.5">
          <SourceSignal on={project.isOpenSource} label="Open source" />
          <SourceSignal on={project.hasCiBuilds} label="CI builds" />
          <SourceSignal on={project.isAssetFree} label="Asset-free" />
        </div>
        <dl className="mt-auto grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
          <div>
            <dt className="flex items-center gap-1.5 text-card/50">
              Signal <HelpLink id="signal" label="What is the Signal score?" dark />
            </dt>
            <dd className="font-mono text-2xl font-bold text-safe">{Math.round(project.signal)}</dd>
          </div>
          <div>
            <dt className="text-card/50">Weighted reviews</dt>
            <dd className="font-mono text-2xl font-bold">{project.totalReviews}</dd>
          </div>
          <div>
            <dt className="text-card/50">Last commit</dt>
            <dd className="font-semibold">{relativeTime(project.lastCommitAt)}</dd>
          </div>
          <div>
            <dt className="text-card/50">Maintainer</dt>
            <dd className="truncate font-semibold">
              {project.maintainerUsername ? `@${project.maintainerUsername}` : "Unclaimed"}
            </dd>
          </div>
        </dl>
        {project.repoUrl && (
          <a
            href={project.repoUrl}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="w-fit text-sm font-semibold text-cta underline-offset-2 hover:underline"
          >
            {new URL(project.repoUrl).host}
            {new URL(project.repoUrl).pathname}
          </a>
        )}
        {!project.maintainerUserId && (
          <ClaimProject slug={project.slug} projectId={project.id} canClaim={canClaim} />
        )}
      </section>

      <ReleasePanel releases={releases} repoUrl={project.repoUrl} hasCiBuilds={project.hasCiBuilds} />
      {viewer && viewer.id === project.maintainerUserId && (
        <PublishReleaseForm slug={project.slug} projectId={project.id} />
      )}

      <section className="tile flex flex-col gap-2 p-5 lg:col-span-2">
        <h2 className="mb-1 flex items-center gap-1.5 text-sm font-bold tracking-wide text-ink/70 uppercase">
          Weighted scores <HelpLink id="review-weight" label="How are reviews weighted?" />
        </h2>
        <MetricBar label="Perf" value={project.performance} />
        <MetricBar label="Orig" value={project.originality} />
        <MetricBar label="Comp" value={project.completeness} />
        <MetricBar label="Setup" value={project.setupEase} />
        <p className="mt-1 text-[11px] text-ink/50">
          Bayesian-smoothed toward 3.2, weighted by reviewer tier, account age, and release recency.
        </p>
      </section>

      <OsBreakdownBar breakdown={project.osBreakdown} />

      <section className="tile p-5 lg:col-span-2">
        {lineage.length > 1 ? (
          <ForkLineageTree
            nodes={lineage}
            currentId={project.id}
            help={<HelpLink id="fork-linking" label="How do I mark a project as a fork?" />}
          />
        ) : (
          <>
            <h2 className="flex items-center gap-1.5 text-sm font-bold tracking-wide text-ink/70 uppercase">
              Fork lineage <HelpLink id="fork-linking" label="How do I mark a project as a fork?" />
            </h2>
            <p className="mt-2 text-sm text-ink/60">No known upstream or downstream forks.</p>
          </>
        )}
        <LinkForkParent
          slug={project.slug}
          projectId={project.id}
          hasParent={project.parentProjectId !== null}
          isMaintainer={viewer?.id === project.maintainerUserId}
          options={forkOptions}
        />
      </section>

      <ScoreHistoryPanel history={history} />

      <div className="lg:col-span-6">
        <TestimonialWall reviews={reviews} releases={releases} slug={project.slug} />
      </div>

      <div className="flex flex-col gap-4 lg:col-span-6">
        <ReviewForm slug={project.slug} releases={releaseOptions} />
        <SecurityReportForm slug={project.slug} releases={releaseOptions} />
        {viewer &&
          atLeast(viewer.tier, "tier_1_community") &&
          !project.aiAssisted &&
          viewer.id !== project.maintainerUserId && (
            <AiReportForm slug={project.slug} projectId={project.id} />
          )}
      </div>
    </main>
  );
}
