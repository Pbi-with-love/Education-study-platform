import { useLocation, useParams } from 'react-router';
import { Page } from '../components/layout/Page';
import { PostView } from '../features/posts';

export default function Post({ userId }: { userId: string }) {
  const { id = '' } = useParams();
  const { state } = useLocation();
  return <Page><div className="max-w-3xl"><PostView key={id} id={id} userId={userId} focus={state?.focus === true} /></div></Page>;
}
