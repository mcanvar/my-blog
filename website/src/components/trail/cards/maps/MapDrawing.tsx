import { MapPin } from './icons'
import { MAP_SIZE, mapScene } from './map-scene'

/** The drawn neighbourhood with the pin in the middle; decoration only. */
export function MapDrawing({ seed, className = '' }: { seed: string; className?: string }) {
  const { parks, water, majorRoads, minorRoads } = mapScene(seed)
  return (
    <div aria-hidden="true" className={`relative overflow-hidden bg-gmap-land ${className}`}>
      <svg
        viewBox={`0 0 ${MAP_SIZE} ${MAP_SIZE}`}
        preserveAspectRatio="xMidYMid slice"
        focusable="false"
        className="absolute inset-0 size-full"
      >
        {parks.map((d) => (
          <path key={d} d={d} className="fill-gmap-park" />
        ))}
        {water?.kind === 'lake' && <path d={water.d} className="fill-gmap-water" />}
        {water?.kind === 'river' && (
          <path
            d={water.d}
            fill="none"
            strokeWidth={water.width}
            strokeLinecap="round"
            className="stroke-gmap-water"
          />
        )}
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          {minorRoads.map((d) => (
            <path
              key={d}
              d={d}
              strokeWidth={2}
              vectorEffect="non-scaling-stroke"
              className="stroke-gmap-road"
            />
          ))}
          {majorRoads.map((d) => (
            <path
              key={d}
              d={d}
              strokeWidth={7}
              vectorEffect="non-scaling-stroke"
              className="stroke-gmap-casing"
            />
          ))}
          {majorRoads.map((d) => (
            <path
              key={d}
              d={d}
              strokeWidth={5}
              vectorEffect="non-scaling-stroke"
              className="stroke-gmap-road"
            />
          ))}
        </g>
      </svg>
      <MapPin className="absolute top-1/2 left-1/2 h-[1.95rem] w-[1.3rem] -translate-x-1/2 -translate-y-[68%]" />
    </div>
  )
}
