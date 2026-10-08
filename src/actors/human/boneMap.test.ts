import { describe, expect, it } from 'vitest';
import { matchHumanoid, partOf } from './boneMap.mjs';

const MIXAMO = [
  'mixamorig:Hips', 'mixamorig:Spine', 'mixamorig:Spine1', 'mixamorig:Spine2', 'mixamorig:Neck', 'mixamorig:Head', 'mixamorig:HeadTop_End',
  'mixamorig:LeftShoulder', 'mixamorig:LeftArm', 'mixamorig:LeftForeArm', 'mixamorig:LeftHand', 'mixamorig:LeftHandIndex1', 'mixamorig:LeftHandThumb2',
  'mixamorig:RightShoulder', 'mixamorig:RightArm', 'mixamorig:RightForeArm', 'mixamorig:RightHand', 'mixamorig:RightHandPinky3',
  'mixamorig:LeftUpLeg', 'mixamorig:LeftLeg', 'mixamorig:LeftFoot', 'mixamorig:LeftToeBase', 'mixamorig:LeftToe_End',
  'mixamorig:RightUpLeg', 'mixamorig:RightLeg', 'mixamorig:RightFoot', 'mixamorig:RightToeBase', 'mixamorig:RightToe_End',
];

describe('humanoid bone matching (P2-042)', () => {
  it('maps a full Mixamo rig, with the colon and without it (GLTFLoader strips it)', () => {
    for (const names of [MIXAMO, MIXAMO.map((n) => n.replace(':', ''))]) {
      const { map, missing } = matchHumanoid(names);
      expect(missing).toEqual([]);
      expect(map.hips).toMatch(/Hips$/);
      expect(map.spine).toHaveLength(3);
      expect((map.spine as string[]).map((n) => n.replace(/^.*rig:?/, ''))).toEqual(['Spine', 'Spine1', 'Spine2']);
      expect(map.head).toMatch(/Head$/);
      expect(map.neck).toMatch(/Neck$/);
      expect(map.thighL).toMatch(/LeftUpLeg$/);
      expect(map.shinL).toMatch(/LeftLeg$/);
      expect(map.footR).toMatch(/RightFoot$/);
      expect(map.handR).toMatch(/RightHand$/);
      expect(map.foreL).toMatch(/LeftForeArm$/);
      expect(map.clavL).toMatch(/LeftShoulder$/);
    }
  });

  it('knows the common alternatives: unprefixed, Unity, Blender, Max biped and VRM', () => {
    const unity = ['Hips', 'Spine', 'Chest', 'UpperChest', 'Neck', 'Head', 'LeftUpperArm', 'LeftLowerArm', 'LeftHand', 'RightUpperArm', 'RightLowerArm', 'RightHand',
      'LeftUpperLeg', 'LeftLowerLeg', 'LeftFoot', 'LeftToes', 'RightUpperLeg', 'RightLowerLeg', 'RightFoot'];
    expect(matchHumanoid(unity).missing).toEqual([]);
    const blender = ['pelvis', 'spine', 'spine.001', 'neck', 'head', 'upper_arm.L', 'forearm.L', 'hand.L', 'upper_arm.R', 'forearm.R', 'hand.R', 'thigh.L', 'shin.L', 'foot.L', 'thigh.R', 'shin.R', 'foot.R'];
    const b = matchHumanoid(blender);
    expect(b.missing).toEqual([]);
    expect(b.map.armL).toBe('upper_arm.L');
    expect(b.map.shinR).toBe('shin.R');
    const biped = ['Bip01 Pelvis', 'Bip01 Spine', 'Bip01 Spine1', 'Bip01 Neck', 'Bip01 Head', 'Bip01 L UpperArm', 'Bip01 L Forearm', 'Bip01 L Hand', 'Bip01 R UpperArm', 'Bip01 R Forearm', 'Bip01 R Hand',
      'Bip01 L Thigh', 'Bip01 L Calf', 'Bip01 L Foot', 'Bip01 R Thigh', 'Bip01 R Calf', 'Bip01 R Foot'];
    expect(matchHumanoid(biped).missing).toEqual([]);
    const vrm = ['J_Bip_C_Hips', 'J_Bip_C_Spine', 'J_Bip_C_Chest', 'J_Bip_C_Neck', 'J_Bip_C_Head', 'J_Bip_L_UpperArm', 'J_Bip_L_LowerArm', 'J_Bip_L_Hand', 'J_Bip_R_UpperArm', 'J_Bip_R_LowerArm', 'J_Bip_R_Hand',
      'J_Bip_L_UpperLeg', 'J_Bip_L_LowerLeg', 'J_Bip_L_Foot', 'J_Bip_R_UpperLeg', 'J_Bip_R_LowerLeg', 'J_Bip_R_Foot'];
    expect(matchHumanoid(vrm).missing).toEqual([]);
  });

  it('prefers hips over pelvis and lists what is missing', () => {
    expect(matchHumanoid(['Pelvis', 'Hips', 'Head']).map.hips).toBe('Hips');
    const m = matchHumanoid(['Hips', 'Spine', 'Head', 'LeftArm', 'LeftForeArm', 'LeftHand']);
    expect(m.missing).toContain('footL');
    expect(m.missing).toContain('armR');
    expect(m.missing).not.toContain('hips');
  });

  it('ignores fingers, toes, eyes and head tips', () => {
    for (const n of ['mixamorig:LeftHandIndex1', 'mixamorig:LeftToeBase', 'mixamorig:HeadTop_End', 'LeftEye', 'Jaw', 'mixamorig:RightHandThumb1']) expect(partOf(n)).toBeNull();
  });
});
