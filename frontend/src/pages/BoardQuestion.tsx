import { useParams } from 'react-router';
import { Page } from '../components/layout/Page';

export default function BoardQuestion() {
  const { id = '' } = useParams();
  return <Page>{id ? <div /> : null}</Page>;
}
