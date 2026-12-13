import { useMemo, useState } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { AlbumCard } from '@/components/media';
import { PhotoViewer } from '@/components/photo-viewer';
import { SegmentRail } from '@/components/tienda-ds';
import { ErrorNote, Eyebrow, Loading, Reveal, Screen, Title, useAsync } from '@/components/ui';
import { C, sans } from '@/constants/theme';
import { api, type Foto } from '@/lib/api';
import { albumsFor, GALLERY_REGIONS as REGIONS, type Album, type RegionKey } from '@/lib/gallery';

export default function Galeria() {
  const { data, error, loading, reload } = useAsync(api.galeria);
  // Sin elección explícita se abre la primera región que tiene galerías (nunca una pantalla vacía por defecto).
  const [chosen, setChosen] = useState<RegionKey | null>(null);
  const counts = useMemo(() => Object.fromEntries(REGIONS.map((r) => [r.key, albumsFor(data ?? [], r.key).reduce((n, a) => n + a.photos.length, 0)])) as Record<RegionKey, number>, [data]);
  const region: RegionKey = chosen ?? REGIONS.find((r) => counts[r.key] > 0)?.key ?? REGIONS[0].key;
  const [open, setOpen] = useState<Album<Foto> | null>(null);
  const { width } = useWindowDimensions();
  const cardWidth = (width - 40 - 14) / 2;

  const albums = useMemo(() => albumsFor(data ?? [], region), [data, region]);
  const photoCount = albums.reduce((sum, album) => sum + album.photos.length, 0);

  return (
    <>
      <Screen topInset={false} onRefresh={reload} refreshing={loading && !!data}>
        <View style={{ paddingHorizontal: 20 }}>
          <Eyebrow>Momentos de comunidad</Eyebrow>
          <Title>Galería</Title>
          <Text style={s.intro}>Elige un país y abre una galería para ver sus fotos.</Text>

          <SegmentRail style={{ marginHorizontal: -20, marginBottom: 14 }} value={region} onChange={(k) => k && setChosen(k as RegionKey)}
            items={REGIONS.map((r) => ({ id: r.key, label: r.short, count: data ? counts[r.key] : undefined }))} />

          {!loading && !error ? (
            <Text style={s.summary}>
              {albums.length === 1 ? '1 galería' : `${albums.length} galerías`} · {photoCount} fotos
            </Text>
          ) : null}
          {loading && !data ? <Loading /> : null}
          {error ? <ErrorNote message={error} onRetry={reload} /> : null}

          <View style={s.grid}>
            {albums.map((album, i) => (
              <Reveal key={album.key} index={i}><AlbumCard
                title={album.title}
                coverUri={album.cover.foto_url}
                count={album.photos.length}
                width={cardWidth}
                onPress={() => setOpen(album)}
              /></Reveal>
            ))}
          </View>
          {!loading && !albums.length && !error ? <Text style={s.empty}>Aún no hay fotos publicadas en esta región.</Text> : null}
        </View>
      </Screen>

      <PhotoViewer visible={!!open} title={open?.title ?? ''} photos={open?.photos ?? []} onClose={() => setOpen(null)} />
    </>
  );
}

const s = StyleSheet.create({
  intro: { fontFamily: sans, color: C.muted, fontSize: 15, lineHeight: 21, marginTop: 8, marginBottom: 18 },
  summary: { fontFamily: sans, color: C.muted, fontSize: 13, fontWeight: '600', marginBottom: 14 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 22 },
  empty: { fontFamily: sans, color: C.muted, marginTop: 20 },
});
