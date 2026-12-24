import { useEffect, useRef, useState } from 'react';
import * as d3 from 'd3';
import type { TimelineEvent, Role, EventType } from '../types';
import { log } from '../lib/logger';
import {
  computeTimelineLayout,
  getMonthKey,
  type PositionedEvent,
} from '../lib/timeline-layout';
import { formatMonthYearLong } from '../lib/format';
import '../styles/timeline.css';

interface TimelineProps {
  events: TimelineEvent[];
  roles: Role[];
}

const EVENT_COLORS: Record<EventType, string> = {
  job: 'var(--color-event-job)',
  promotion: 'var(--color-event-promotion)',
  certification: 'var(--color-event-certification)',
  award: 'var(--color-event-award)',
  education: 'var(--color-event-education)',
};

const EVENT_ICONS: Record<EventType, string> = {
  job: '◆',
  promotion: '↑',
  certification: '☑',
  award: '♛',
  education: '⚑',
};

export function Timeline({ events, roles }: TimelineProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [hoveredEvents, setHoveredEvents] = useState<TimelineEvent[]>([]);
  const [pinnedEvents, setPinnedEvents] = useState<TimelineEvent[]>([]);
  const pinnedRef = useRef<TimelineEvent[]>([]);

  const markPinnedRef = useRef<(() => void) | null>(null);

  // Keep ref in sync so D3 closures can read current pinned state
  useEffect(() => {
    pinnedRef.current = pinnedEvents;
    markPinnedRef.current?.();
  }, [pinnedEvents]);

  const displayEvents = pinnedEvents.length > 0 ? pinnedEvents : hoveredEvents;
  const isPinned = pinnedEvents.length > 0;

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl || events.length === 0) {
      log.warn('D3', `Timeline: no data to render (events=${events.length})`);
      return;
    }

    log.info('D3', `Timeline: rendering ${events.length} events, ${roles.length} roles`);

    const svg = d3.select(svgEl);
    const measure = () => svgEl.parentElement?.clientWidth || 1000;
    let renderedWidth = 0;

    // Draws the whole chart for the current container width. Resizing redraws
    // from the layout instead of patching individual elements, so every part
    // (centre line, "Now" marker, role spans, nodes) always agrees.
    const render = (animate: boolean) => {
      renderedWidth = measure();
      // A redraw replaces every node, so nothing is hovered or focused any more.
      if (!animate) setHoveredEvents([]);

      // ── Compute layout (pure, testable) ─────────────────
      const layout = computeTimelineLayout(events, roles, renderedWidth);
      const { xScale, height, margin, width, positionedEvents, roleSpans, groupedByMonth } = layout;

      // ── D3 rendering (DOM only — no layout logic here) ──
      svg.selectAll('*').interrupt().remove();

      const g = svg
        .attr('width', width + margin.left + margin.right)
        .attr('height', height + margin.top + margin.bottom)
        .append('g')
        .attr('transform', `translate(${margin.left},${margin.top})`);

      // ── Axis ──────────────────────────────────────────
      const xAxis = d3
        .axisBottom(xScale)
        .ticks(d3.timeYear.every(1))
        .tickFormat(d3.timeFormat('%Y') as unknown as (d: d3.AxisDomain) => string)
        .tickSize(0);

      const axisG = g
        .append('g')
        .attr('class', 'timeline-axis')
        .attr('aria-hidden', 'true')
        .attr('transform', `translate(0,${height / 2})`)
        .call(xAxis as unknown as d3.Axis<Date>);

      axisG.select('.domain').attr('stroke', 'var(--color-border)').attr('stroke-width', 2);
      axisG
        .selectAll('.tick text')
        .attr('fill', 'var(--color-text-subtle)')
        .attr('font-family', 'var(--font-mono)')
        .attr('font-size', '12px')
        .attr('dy', '1.5em');

      // ── Center line glow ──────────────────────────────
      g.append('line')
        .attr('class', 'timeline-center-line')
        .attr('x1', 0)
        .attr('x2', width)
        .attr('y1', height / 2)
        .attr('y2', height / 2)
        .attr('stroke', 'var(--color-border)')
        .attr('stroke-width', 2)
        .attr('stroke-dasharray', '4 4')
        .attr('opacity', 0.5);

      // ── "Now" marker ──────────────────────────────────
      if (layout.nowX !== null) {
        g.append('line')
          .attr('x1', layout.nowX)
          .attr('x2', layout.nowX)
          .attr('y1', height / 2 - 25)
          .attr('y2', height / 2 + 25)
          .attr('stroke', 'var(--color-accent)')
          .attr('stroke-width', 1.5)
          .attr('stroke-dasharray', '3 2')
          .attr('opacity', 0.5);
        g.append('text')
          .attr('x', layout.nowX)
          .attr('y', height / 2 + 38)
          .attr('text-anchor', 'middle')
          .attr('fill', 'var(--color-accent)')
          .attr('font-family', 'var(--font-mono)')
          .attr('font-size', '10px')
          .attr('font-weight', '600')
          .text('Now');
      }

      // ── Role spans ────────────────────────────────────
      roleSpans.forEach((rs, idx) => {
        g.append('rect')
          .attr('class', 'timeline-role-span')
          .attr('x', rs.x0)
          .attr('y', rs.y - 3)
          .attr('width', Math.max(0, rs.x1 - rs.x0))
          .attr('height', 6)
          .attr('rx', 3)
          .attr('fill', 'var(--color-accent)')
          .attr('opacity', 0.15);

        g.append('text')
          .attr('class', 'timeline-role-label')
          .attr('x', (rs.x0 + rs.x1) / 2)
          .attr('y', rs.y + (idx % 2 === 0 ? 22 : -12))
          .attr('text-anchor', 'middle')
          .attr('fill', 'var(--color-text-muted)')
          .attr('font-family', 'var(--font-mono)')
          .attr('font-size', '11px')
          .text(rs.role.company);
      });

      // ── Event nodes ───────────────────────────────────
      const monthEventsFor = (d: PositionedEvent) => groupedByMonth.get(d.monthKey) || [d.event];

      const preview = (node: SVGGElement, d: PositionedEvent) => {
        d3.select(node).select('.timeline-dot').interrupt().transition().duration(200).attr('r', 14);
        if (pinnedRef.current.length === 0) setHoveredEvents(monthEventsFor(d));
      };
      const endPreview = (node: SVGGElement) => {
        d3.select(node).select('.timeline-dot').interrupt().transition().duration(200).attr('r', 10);
        setHoveredEvents([]);
      };
      const togglePin = (d: PositionedEvent) => {
        const isAlreadyPinned =
          pinnedRef.current.length > 0 && getMonthKey(pinnedRef.current[0].date) === d.monthKey;
        setPinnedEvents(isAlreadyPinned ? [] : monthEventsFor(d));
        setHoveredEvents([]);
      };

      // Each node is a real control: reachable with Tab, announced with what
      // it shows, and operable with Enter/Space — not only with a mouse.
      const nodeGroups = g
        .selectAll<SVGGElement, PositionedEvent>('.timeline-node')
        .data(positionedEvents)
        .enter()
        .append('g')
        .attr('class', (d) => 'timeline-node' + (d.isGrouped ? ' timeline-node--grouped' : ''))
        .attr('transform', (d) => `translate(${d.x},${d.y})`)
        .attr('role', 'button')
        .attr('tabindex', 0)
        .attr('aria-pressed', 'false')
        .attr('aria-label', (d) => {
          const month = formatMonthYearLong(d.event.date);
          const count = monthEventsFor(d).length;
          return count > 1
            ? `${month}: ${count} events, including ${d.event.title}`
            : `${month}: ${d.event.title}`;
        })
        .style('cursor', 'pointer')
        .on('mouseenter', function (_, d) { preview(this, d); })
        .on('mouseleave', function () { endPreview(this); })
        .on('focus', function (_, d) { preview(this, d); })
        .on('blur', function () { endPreview(this); })
        .on('click', (_, d) => togglePin(d))
        .on('keydown', (event: KeyboardEvent, d) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            if (event.repeat) return; // holding the key must not toggle repeatedly
            togglePin(d);
          }
        });

      // Connector lines from node to axis
      nodeGroups
        .append('line')
        .attr('class', 'timeline-connector')
        .attr('y1', (d) => -d.yOffset)
        .attr('y2', 0)
        .attr('stroke', 'var(--color-border)')
        .attr('stroke-width', 1)
        .attr('opacity', 0.4)
        .attr('stroke-dasharray', '2 3')
        .style('pointer-events', 'none');

      // Event circles
      const dots = nodeGroups
        .append('circle')
        .attr('class', 'timeline-dot')
        .attr('r', animate ? 0 : 10)
        .attr('fill', (d) => EVENT_COLORS[d.event.eventType as EventType] || 'var(--color-accent)')
        .attr('stroke', 'var(--color-bg-card)')
        .attr('stroke-width', 3);
      if (animate) {
        dots.transition().duration(600).delay((_, i) => i * 80).attr('r', 10);
      }

      // Grouped-month indicator ring
      nodeGroups
        .filter((d) => d.isGrouped)
        .append('circle')
        .attr('class', 'timeline-group-ring')
        .attr('r', 14)
        .attr('fill', 'none')
        .attr('stroke', 'var(--color-accent)')
        .attr('stroke-width', 1.5)
        .attr('stroke-dasharray', '3 2')
        .attr('opacity', 0.5)
        .style('pointer-events', 'none');

      // Pulse ring for the most recent event (events arrive oldest → newest).
      // Selected by data index: counting sibling elements breaks as soon as
      // anything else is drawn in the same group.
      if (layout.lastEvent) {
        const lastIdx = positionedEvents.length - 1;
        nodeGroups
          .filter((_, i) => i === lastIdx)
          .append('circle')
          .attr('class', 'timeline-pulse')
          .attr('r', 10)
          .attr('fill', 'none')
          .attr('stroke', EVENT_COLORS[layout.lastEvent.event.eventType as EventType] || 'var(--color-accent)')
          .attr('stroke-width', 2)
          .attr('opacity', 0.6)
          .style('pointer-events', 'none')
          .style('animation', 'timeline-pulse 2s ease-out infinite');
      }

      // Event icons
      const icons = nodeGroups
        .append('text')
        .attr('class', 'timeline-icon')
        .attr('text-anchor', 'middle')
        .attr('dominant-baseline', 'central')
        .attr('font-size', '10px')
        .attr('fill', 'var(--color-bg-card)')
        .attr('font-weight', 'bold')
        .attr('aria-hidden', 'true')
        .text((d) => EVENT_ICONS[d.event.eventType as EventType] || '●')
        .style('pointer-events', 'none')
        .style('opacity', animate ? 0 : 1);
      if (animate) {
        icons.transition().duration(400).delay((_, i) => i * 80 + 300).style('opacity', 1);
      }

      // Hit area (invisible, larger than the dot)
      nodeGroups.append('circle').attr('class', 'timeline-hit-area').attr('r', 20).attr('fill', 'transparent');

      markPinned();
    };

    // Reflect the pinned month on the nodes for assistive technology.
    const markPinned = () => {
      const pinnedMonth = pinnedRef.current.length > 0 ? getMonthKey(pinnedRef.current[0].date) : null;
      svg
        .selectAll<SVGGElement, PositionedEvent>('.timeline-node')
        .attr('aria-pressed', (d) => String(d.monthKey === pinnedMonth));
    };
    markPinnedRef.current = markPinned;

    const prefersReducedMotion =
      typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    render(!prefersReducedMotion);

    // ── Responsive ────────────────────────────────────────
    // Mobile browsers fire `resize` whenever the address bar shows or hides
    // while scrolling. Only a change in width needs a redraw.
    const onResize = () => {
      if (measure() !== renderedWidth) render(false);
    };
    window.addEventListener('resize', onResize);

    return () => {
      window.removeEventListener('resize', onResize);
      markPinnedRef.current = null;
      svg.selectAll('*').interrupt();
    };
  }, [events, roles]);

  return (
    <section id="timeline" className="timeline-section">
      <div className="container">
        <p className="section-label">The Journey</p>
        <h2 className="section-title">A career told in data points</h2>
        <p className="timeline-section__intro">
          Hover over any point to preview, or click to pin a month and scroll through every
          event. Click again (or ✕) to unpin.
        </p>
      </div>
      <div className="container">
        <div className="timeline-section__chart">
          {/* role="group", not "img": the event markers inside are interactive,
              and an image role would hide them from assistive technology. */}
          <svg ref={svgRef} className="timeline-svg" role="group" aria-label="Career timeline" />
        </div>
      </div>
      <div className="container">
        <div className="timeline-legend">
          {(Object.entries(EVENT_ICONS) as [EventType, string][]).map(([type, icon]) => (
            <div key={type} className="timeline-legend__item">
              <span className="timeline-legend__dot" style={{ background: EVENT_COLORS[type] }}>
                {icon}
              </span>
              <span className="timeline-legend__label">
                {type.charAt(0).toUpperCase() + type.slice(1)}
              </span>
            </div>
          ))}
        </div>
      </div>
      {displayEvents.length > 0 && (
        <div
          className={`timeline-card timeline-card--hover${isPinned ? ' timeline-card--pinned' : ''}`}
          role="region"
          aria-label="Timeline event details"
          aria-live="polite"
        >
          <p className="timeline-card__date-header">
            {formatMonthYearLong(displayEvents[0].date)}
            {isPinned && (
              <button
                type="button"
                className="timeline-card__unpin"
                onClick={() => setPinnedEvents([])}
                aria-label="Unpin"
              >
                ✕
              </button>
            )}
          </p>
          <div className="timeline-card__list">
            {displayEvents.map((ev) => (
              <div key={ev.id} className="timeline-card__item">
                <span
                  className="timeline-card__type"
                  style={{ color: EVENT_COLORS[ev.eventType as EventType] }}
                >
                  {ev.eventType}
                </span>
                <h3 className="timeline-card__title">{ev.title}</h3>
                {ev.company && <p className="timeline-card__company">{ev.company}</p>}
                <p className="timeline-card__desc">{ev.description}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}