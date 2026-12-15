import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import type { Project } from '../../types/crm';
import { collectCrewJobPackData, generateCrewJobPackPdf } from '../crewJobPackPdf';

const populatedProject = {
  id: 'proj-crew-pack-test',
  projectNumber: 'JOB-2026-101',
  title: 'Crew Pack Test House',
  clientName: 'Test Client',
  siteAddress: '10 Test Road, Auckland',
  profile: 'TRS Corrugate 0.55mm',
  material: '0.55mm ColorCote',
  colorName: 'FlaxPod',
  roofAreaM2: 96,
  roofPlanModel: {
    planes: [
      {
        id: 'plane-a',
        code: 'A',
        label: 'BLUE A',
        name: 'North Plane',
        color: '#2563eb',
        planPolygon: [
          { x: 0, y: 4 },
          { x: 8, y: 4 },
          { x: 8, y: 10 },
          { x: 0, y: 10 }
        ],
        pitchDeg: 25,
        eaveWidthM: 8,
        slopeLength: 6,
        orderedSheetLengthM: 6.35,
        area: 48
      },
      {
        id: 'plane-b',
        code: 'B',
        label: 'GREEN B',
        name: 'South Plane',
        color: '#16a34a',
        planPolygon: [
          { x: 0, y: 0 },
          { x: 8, y: 0 },
          { x: 8, y: 4 },
          { x: 0, y: 4 }
        ],
        pitchDeg: 25,
        eaveWidthM: 8,
        slopeLength: 6,
        area: 48
      }
    ],
    layout: {
      parents: [
        {
          id: 'parent-1',
          sheetNumber: 1,
          length: 6.35,
          pieces: [
            {
              id: 'piece-a1',
              parentSheetId: 'parent-1',
              length: 6.35,
              width: 0.762,
              cutFrom: 0,
              orientation: 'normal',
              targetPlaneId: 'plane-a',
              placement: { origin: { x: 0, y: 0 }, rotation: 0, flipped: false },
              underlapSide: 'left'
            },
            {
              id: 'piece-b1',
              parentSheetId: 'parent-1',
              length: 2.4,
              width: 0.762,
              cutFrom: 6.35,
              orientation: 'flipped180',
              targetPlaneId: 'plane-b',
              placement: { origin: { x: 0, y: 0 }, rotation: 0, flipped: true },
              underlapSide: 'left',
              note: 'Offcut from A'
            }
          ],
          remaining: 0,
          utilization: 100
        },
        {
          id: 'parent-2',
          sheetNumber: 2,
          length: 6.35,
          pieces: [
            {
              id: 'piece-b2',
              parentSheetId: 'parent-2',
              length: 3.6,
              width: 0.762,
              cutFrom: 0,
              orientation: 'normal',
              targetPlaneId: 'plane-b',
              placement: { origin: { x: 0, y: 0 }, rotation: 0, flipped: false },
              underlapSide: 'left'
            }
          ],
          remaining: 2.75,
          utilization: 57
        }
      ],
      sections: [
        {
          planeId: 'plane-a',
          code: 'A',
          label: 'BLUE A',
          name: 'North Plane',
          color: '#2563eb',
          pitchDeg: 25,
          underlapSide: 'left',
          role: 'producer',
          slopeLengthM: 6,
          orderedSheetLengthM: 6.35,
          eaveWidthM: 8,
          areaM2: 48,
          sheetCount: 1,
          offcutsProduced: 1,
          offcutsReused: 0,
          pairingNote: 'Produces offcut for South Plane'
        },
        {
          planeId: 'plane-b',
          code: 'B',
          label: 'GREEN B',
          name: 'South Plane',
          color: '#16a34a',
          pitchDeg: 25,
          underlapSide: 'left',
          role: 'receiver',
          slopeLengthM: 6,
          eaveWidthM: 8,
          areaM2: 48,
          sheetCount: 2,
          offcutsProduced: 0,
          offcutsReused: 1,
          pairingNote: 'Receives offcut from North Plane'
        }
      ],
      placementMap: [
        {
          planeId: 'plane-a',
          planeName: 'North Plane',
          pieces: [
            {
              pieceId: 'piece-a1',
              parentId: 'parent-1',
              parentSheetNumber: 1,
              length: 6.35,
              isOffcut: false,
              orientation: 'normal',
              note: 'Full length',
              color: '#2563eb'
            }
          ]
        },
        {
          planeId: 'plane-b',
          planeName: 'South Plane',
          pieces: [
            {
              pieceId: 'piece-b1',
              parentId: 'parent-1',
              parentSheetNumber: 1,
              length: 2.4,
              isOffcut: true,
              orientation: 'flipped180',
              note: 'Offcut from A',
              color: '#16a34a'
            },
            {
              pieceId: 'piece-b2',
              parentId: 'parent-2',
              parentSheetNumber: 2,
              length: 3.6,
              isOffcut: false,
              orientation: 'normal',
              note: '',
              color: '#16a34a'
            }
          ]
        }
      ],
      wastePercent: 12.5,
      totalOrderedArea: 108,
      totalRoofArea: 96,
      totalOrderedMetres: 12.7,
      totalRoofMetres: 12.0,
      savedMetres: 2.4,
      dollarValueSavedNZD: 0,
      totalOffcutsReused: 1,
      receivingZones: [],
      pairingLinks: []
    },
    facets: [
      {
        id: 'facet-a',
        name: 'North Plane',
        facetType: 'monopitch',
        pitchDeg: 25,
        eaveWidthMm: 8000,
        slopeLengthMm: 6000,
        sheetCount: 2,
        colorName: 'FlaxPod',
        gauge: '0.55mm',
        profileKey: 'corrugate_762',
        purlinSpacingMm: 900,
        sheets: [
          {
            id: 'lr-1',
            sheetNumber: 'N-01',
            facetId: 'facet-a',
            facetName: 'North Plane',
            pitchDeg: 25,
            orderLengthMm: 6350,
            cutLengthMm: 6000,
            topCut: 'square',
            topAngleDeg: 0,
            bottomCut: 'square',
            bottomAngleDeg: 0,
            effectiveCoverMm: 762,
            eavesOverhangMm: 50,
            hasDiagonalCut: false,
            offcutLengthMm: 350,
            offcutReused: false,
            status: 'pending'
          },
          {
            id: 'lr-2',
            sheetNumber: 'N-02',
            facetId: 'facet-a',
            facetName: 'North Plane',
            pitchDeg: 25,
            orderLengthMm: 6350,
            cutLengthMm: 5850,
            topCut: 'rake_left',
            topAngleDeg: 25,
            bottomCut: 'square',
            bottomAngleDeg: 0,
            effectiveCoverMm: 762,
            eavesOverhangMm: 50,
            hasDiagonalCut: true,
            offcutLengthMm: 500,
            offcutReused: true,
            offcutDestinationNotes: 'Flip to South Plane',
            status: 'pending'
          }
        ]
      }
    ],
    flashingAssignments: [
      {
        id: 'fl-1',
        lineId: 'edge-1',
        lineLabel: 'Ridge #1',
        flashingKind: 'ridge',
        profileId: 'ridge-std',
        profileName: 'Ridge Cap Standard',
        productCode: 'RIDGE-01',
        developedBlankWidthMm: 400,
        girthTier: '301-450mm',
        bendCount: 2,
        material: '0.55mm ColorCote',
        colorName: 'FlaxPod',
        planLengthM: 8,
        trueSlopeLengthM: 8,
        pieceLengthLm: 3,
        pieceLengthMm: 3000,
        quantity: 3,
        totalLinearMetres: 9,
        notes: 'Laps 150mm',
        assignedAt: '2026-12-15T00:00:00.000Z'
      }
    ]
  }
} as unknown as Project;

async function main() {
  const data = collectCrewJobPackData({ project: populatedProject, generatedBy: 'Tester' });
  assert.equal(data.planPolygons.length, 2, 'Roof plan should include both plane polygons');
  assert.equal(data.planeLayouts.length, 2, 'Layout should include both planes');
  assert.equal(data.planeLayouts[0].exactPieces.length, 1, 'Plane A should have one exact sheet placement');
  assert.equal(data.planeLayouts[1].exactPieces.length, 2, 'Plane B should have two exact sheet placements');
  assert.equal(data.planeLayouts[0].longRunSheets.length, 2, 'Matched long-run facet should attach to plane A');
  assert.equal(data.cutListParents.length, 2, 'Cut list should include both parent sheets');
  assert.equal(data.longRunCutRows.length, 2, 'Long-run cut list should include both sheets');
  assert.equal(data.flashings.length, 1, 'Flashings should include the assigned ridge flashing');
  assert.equal(data.totalAreaM2, 96, 'Area should use saved roof area');
  assert.equal(data.totalSheets, 2, 'Sheet count should use parent sheet count when totals are absent');
  assert.equal(data.warnings.length, 0, 'Populated job should have no data warnings');

  const bytes = await generateCrewJobPackPdf({ project: populatedProject, generatedBy: 'Tester' });
  assert.ok(bytes.byteLength > 5000, 'Crew job pack PDF should contain data');
  assert.equal(new TextDecoder().decode(bytes.slice(0, 5)), '%PDF-', 'Crew job pack should start with a PDF header');
  const parsed = await PDFDocument.load(bytes);
  assert.ok(parsed.getPageCount() >= 5, 'Crew job pack should have summary, plan, layout, cut list and flashings pages');
  parsed.getPages().forEach((page) => {
    const { width, height } = page.getSize();
    assert.ok(Math.abs(width - 595.28) < 0.1 && Math.abs(height - 841.89) < 0.1, 'Every page should be A4 portrait');
  });

  const emptyProject = {
    id: 'proj-crew-pack-empty',
    projectNumber: 'JOB-EMPTY',
    title: 'Empty Job',
    clientName: 'No Client',
    siteAddress: 'No Site',
    roofPlanModel: {}
  } as unknown as Project;
  const emptyData = collectCrewJobPackData({ project: emptyProject });
  assert.ok(emptyData.warnings.length >= 4, 'Empty job should report missing plan, layout, cut list and flashings');
  const emptyBytes = await generateCrewJobPackPdf({ project: emptyProject });
  const emptyParsed = await PDFDocument.load(emptyBytes);
  assert.ok(emptyParsed.getPageCount() >= 5, 'Empty pack should still produce complete A4 pages with data checks');

  console.log('crewJobPackPdf tests passed');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
