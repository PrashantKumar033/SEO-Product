'use client';
export default function ErrorPage({ reset }: { reset: () => void }) { return <main id="main" className="container section"><h1>We couldn’t load this page.</h1><p>Please try again. Your saved project stays in your workspace.</p><button className="button" onClick={reset}>Try again</button></main>; }
