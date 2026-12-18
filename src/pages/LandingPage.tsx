import { Button, ButtonLink } from '../components/Button'
import { Container } from '../components/Container'
import { BoltIcon, FeatureTile, LayersIcon, PeopleIcon } from '../components/FeatureTile'
import { HorizonGlow } from '../components/HorizonGlow'

export function LandingPage() {
  return (
    <section
      aria-labelledby="hero-heading"
      className="relative isolate -mt-18 flex flex-1 items-center overflow-hidden pt-18"
    >
      <HorizonGlow />

      <Container className="relative grid gap-16 pt-16 pb-36 sm:pt-24 sm:pb-44 xl:py-24 xl:grid-cols-[minmax(0,1fr)_26rem] xl:items-center xl:gap-12">
        <div>
          <h1
            id="hero-heading"
            className="text-[2.6rem] leading-[1.02] font-bold tracking-[-0.035em] sm:text-6xl lg:text-7xl xl:text-[3.75rem]"
          >
            <span className="block text-warm-white">Discover hackathons.</span>
            <span className="block text-orange">Find the right teammates.</span>
          </h1>

          <p className="mt-7 max-w-xl text-lg leading-relaxed text-warm-white/85 sm:text-xl">
            Join hackathons, meet builders who complement your skills and bring ideas to life
            together.
          </p>

          <div className="mt-10 flex flex-wrap items-center gap-4">
            <Button variant="primary" comingSoon aria-describedby="hero-availability">
              Explore hackathons
              <span aria-hidden="true">→</span>
            </Button>
            <ButtonLink variant="outline" href="#how-it-works">
              How it works
            </ButtonLink>
          </div>

          <p id="hero-availability" className="mt-5 text-sm text-grey">
            Hackathon listings and accounts are coming soon.
          </p>
        </div>

        <div id="how-it-works" className="scroll-mt-24">
          <h2 className="sr-only">How it works</h2>
          <ul className="grid gap-6 sm:grid-cols-3 sm:gap-5">
            <FeatureTile
              icon={<BoltIcon />}
              title="Discover"
              description="Find relevant hackathons."
            />
            <FeatureTile
              icon={<PeopleIcon />}
              title="Connect"
              description="Meet compatible teammates."
            />
            <FeatureTile
              icon={<LayersIcon />}
              title="Build"
              description="Turn ideas into real projects."
            />
          </ul>
        </div>
      </Container>
    </section>
  )
}
