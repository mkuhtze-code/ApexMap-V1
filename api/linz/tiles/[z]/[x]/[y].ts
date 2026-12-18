import { handleIntakeRequest } from '../../../../../src/server/intakeApi';

export const config = { runtime: 'nodejs', maxDuration: 15 };

export default { fetch: handleIntakeRequest };
