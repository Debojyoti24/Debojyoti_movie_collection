import { UiProvider } from './components/ui';
import { useRoute } from './router';
import AddMovie from './views/AddMovie';
import { MoviesList, SeriesDetail, SeriesList, TrashView } from './views/Lists';
import { AddMenu, Home, SeeMenu } from './views/Menus';
import Player from './views/Player';
import SeriesEdit from './views/SeriesEdit';

function Screen() {
  const [a, b, c] = useRoute();

  if (a === 'add' && !b) return <AddMenu />;
  if (a === 'add' && b === 'movie') return <AddMovie />;
  if (a === 'add' && b === 'series') return <SeriesEdit key={c ?? 'new'} seriesId={c} />;
  if (a === 'see' && !b) return <SeeMenu />;
  if (a === 'see' && b === 'movies') return <MoviesList />;
  if (a === 'see' && b === 'series') return <SeriesList />;
  if (a === 'trash') return <TrashView />;
  if (a === 'series' && b) return <SeriesDetail key={b} id={b} />;
  if (a === 'play' && b) return <Player key={b} id={b} idx={Number(c) || 0} />;
  return <Home />;
}

export default function App() {
  return (
    <UiProvider>
      <Screen />
    </UiProvider>
  );
}
