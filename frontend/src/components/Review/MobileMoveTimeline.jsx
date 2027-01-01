import { useEffect, useRef } from 'react';
import MoveLabel from './MoveLabel';

export default function MobileMoveTimeline({ reviews, selectedIndex, onSelectMove }) {
  const timelineRef = useRef(null);

  useEffect(() => {
    if (selectedIndex === null || selectedIndex === undefined) return;
    const selectedMove = timelineRef.current?.querySelector(
      `[data-move-index="${selectedIndex}"]`,
    );
    selectedMove?.scrollIntoView({
      behavior: 'smooth',
      inline: 'center',
      block: 'nearest',
    });
  }, [selectedIndex, reviews]);

  if (!reviews?.length) return null;

  return (
    <div
      ref={timelineRef}
      className="mobile-review-timeline"
      role="group"
      aria-label="Move timeline"
    >
      {reviews.map((move, index) => (
        <button
          key={index}
          type="button"
          data-move-index={index}
          aria-label={`${move.num}, ${move.quality}`}
          aria-pressed={index === selectedIndex}
          onClick={() => onSelectMove(index)}
          className={`mobile-review-timeline__move ${
            index === selectedIndex ? 'is-selected' : ''
          }`}
        >
          <MoveLabel san={move.num} truncate={false} />
        </button>
      ))}
    </div>
  );
}
