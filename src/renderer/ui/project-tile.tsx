import { glyphCells, glyphSide } from "../../shared/project-glyph.ts";
import { inDeck } from "../../shared/deck.ts";
import { DeckTile } from "./deck-tile.tsx";
import { useLooks, type ProjectFace } from "../looks/project-looks.tsx";

type TileSize = 14 | 18 | 28 | 56;

interface ProjectTileProps {
  projectId: string;
  size?: TileSize;
  testId?: string;
}

const shapes: Record<TileSize, { box: string; cell: number }> = {
  14: { box: "size-[14px] rounded-[4px]", cell: 2 },
  18: { box: "size-[18px] rounded-[5px]", cell: 2 },
  28: { box: "size-7 rounded-[7px]", cell: 3 },
  56: { box: "size-14 rounded-[14px]", cell: 5 },
};

export function Glyph({ face, cell }: { face: Pick<ProjectFace, "name" | "seed">; cell: number }) {
  const side = cell * glyphSide;
  return (
    <svg
      width={side}
      height={side}
      viewBox={`0 0 ${String(glyphSide)} ${String(glyphSide)}`}
      fill="currentColor"
      shapeRendering="crispEdges"
      aria-hidden="true"
      className="block"
    >
      {glyphCells(face.name, face.seed).map(([x, y]) => (
        <rect key={`${String(x)} ${String(y)}`} x={x} y={y} width={1} height={1} />
      ))}
    </svg>
  );
}

export function TileFace({ face, size = 18 }: { face: ProjectFace; size?: TileSize }) {
  const { box, cell } = shapes[size];
  if (face.image !== null) {
    return (
      <span className={`block flex-none overflow-hidden ${box}`}>
        <img
          src={`data:image/png;base64,${face.image}`}
          alt=""
          draggable={false}
          className="block size-full object-cover"
        />
      </span>
    );
  }
  return (
    <span data-hue={face.hue} className={`grid flex-none place-items-center hue-tile ${box}`}>
      <Glyph face={face} cell={cell} />
    </span>
  );
}

export function ProjectTile({ projectId, size = 18, testId }: ProjectTileProps) {
  const face = useLooks().faceOf(projectId);
  if (inDeck(projectId)) return <DeckTile size={size} />;
  if (face === undefined) return null;
  return (
    <span
      data-testid={testId}
      data-hue={face.image === null ? face.hue : undefined}
      data-seed={face.image === null ? face.seed : undefined}
      data-image={face.image === null ? undefined : "true"}
      aria-hidden="true"
      className="flex flex-none"
    >
      <TileFace face={face} size={size} />
    </span>
  );
}
