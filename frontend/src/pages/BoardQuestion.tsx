import { useCallback } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Page } from '../components/layout/Page';
import { QuestionView } from '../features/board';

export default function BoardQuestion() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const handleWithdrawn = useCallback(() => {
    void navigate('/board', { replace: true, state: { statusMessage: 'Question withdrawn.' } });
  }, [navigate]);

  return (
    <Page>
      <QuestionView key={id} id={id} onWithdrawn={handleWithdrawn} />
    </Page>
  );
}
