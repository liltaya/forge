import { EffectComposer, N8AO, SMAA, ToneMapping } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import { useView } from '../view';

/** Ambient occlusion and filmic tone mapping. Low quality skips the occlusion. */
export function Effects() {
  const high = useView((state) => state.quality === 'high');
  return high ? (
    <EffectComposer multisampling={0}>
      <N8AO aoRadius={0.55} distanceFalloff={0.6} intensity={2.6} quality="medium" halfRes />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <SMAA />
    </EffectComposer>
  ) : (
    <EffectComposer multisampling={0}>
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <SMAA />
    </EffectComposer>
  );
}
