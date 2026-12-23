import { useEffect, useRef, useState, useCallback } from 'react';
import { Nav } from './components/Nav';
import { Hero } from './components/Hero';
import { Timeline } from './components/Timeline';
import { Skills } from './components/Skills';
import { Experience } from './components/Experience';
import { Projects } from './components/Projects';
import { Contact } from './components/Contact';
import { ResumePrint } from './components/ResumePrint';
import { ErrorScreen } from './components/ErrorScreen';
import { log } from './lib/logger';
import { ErrorBoundary } from './components/ErrorBoundary';
import { loadProfileData, clearStaleStorageKeys, resetDatabase } from './data/db';
import type { ProfileData } from './types';
import './App.css';
import './styles/snowflakes.css';
import './styles/print.css';

export default function App() {
  const [data, setData] = useState<ProfileData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showSnowflakes, setShowSnowflakes] = useState(true);

  // Only the most recent load may update state. Without this, a slow first
  // attempt finishing after "Try again" could overwrite the newer result.
  const loadIdRef = useRef(0);

  const loadData = useCallback(async () => {
    const loadId = ++loadIdRef.current;
    setError(null);
    setData(null);
    log.info('APP', '=== Loading profile data ===');

    try {
      const data = await loadProfileData();
      if (loadId !== loadIdRef.current) return;
      log.info('APP', `Loaded: ${data.roles.length} roles, ${data.events.length} events, ${data.tools.length} tools, ${data.skills.length} skills, ${data.education.length} education, ${data.awards.length} awards, ${data.projects.length} projects, ${data.graph.nodes.length} graph nodes, ${data.graph.links.length} graph links`);
      setData(data);
    } catch (err) {
      if (loadId !== loadIdRef.current) return;
      const message = err instanceof Error ? err.message : 'Failed to load data';
      log.error('APP', `Initialization failed: ${message}`, err);
      setError(message);
    }
  }, []);

  // "Try again": throw away whatever was loaded so the retry really re-fetches.
  const retry = useCallback(() => {
    resetDatabase();
    loadData();
  }, [loadData]);

  useEffect(() => {
    log.info('APP', 'App component mounted');
    // Free the storage older versions of the site used for a database cache.
    clearStaleStorageKeys();
    loadData();
  }, [loadData]);

  // Hide snowflakes once the user scrolls to "The Journey" (Timeline) section
  useEffect(() => {
    const handleScroll = () => {
      const timeline = document.getElementById('timeline');
      if (timeline) {
        const fadePoint = timeline.offsetTop - window.innerHeight * 0.5;
        setShowSnowflakes(window.scrollY < fadePoint);
      }
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', handleScroll);
    handleScroll();
    return () => {
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleScroll);
    };
    // Re-run once the sections exist: #timeline is not in the DOM while loading.
  }, [data]);

  if (error) {
    return <ErrorScreen error={error} onRetry={retry} />;
  }

  if (!data) {
    return (
      <div className="loading-screen" role="status" aria-live="polite">
        <div className="loading-screen__spinner" aria-hidden="true" />
        <p className="loading-screen__text">Loading the story…</p>
      </div>
    );
  }

  return (
    <>
      <div className={`snowflakes ${showSnowflakes ? '' : 'snowflakes--hidden'}`} aria-hidden="true">
        <div className="snowflake"><div className="inner">❅</div></div>
        <div className="snowflake"><div className="inner">❅</div></div>
        <div className="snowflake"><div className="inner">❅</div></div>
        <div className="snowflake"><div className="inner">❅</div></div>
        <div className="snowflake"><div className="inner">❅</div></div>
        <div className="snowflake"><div className="inner">❅</div></div>
        <div className="snowflake"><div className="inner">❅</div></div>
        <div className="snowflake"><div className="inner">❅</div></div>
        <div className="snowflake"><div className="inner">❅</div></div>
        <div className="snowflake"><div className="inner">❅</div></div>
        <div className="snowflake"><div className="inner">❅</div></div>
        <div className="snowflake"><div className="inner">❅</div></div>
      </div>
      {/* A rendering error in any section shows the error screen instead of
          leaving a blank page. */}
      <ErrorBoundary onRetry={retry}>
        <Nav />
        <main>
          <Hero />
          <Timeline events={data.events} roles={data.roles} />
          <Skills graph={data.graph} />
          <Projects projects={data.projects} />
          <Experience roles={data.roles} education={data.education} awards={data.awards} />
          <Contact />
        </main>
        <ResumePrint data={data} />
      </ErrorBoundary>
    </>
  );
}