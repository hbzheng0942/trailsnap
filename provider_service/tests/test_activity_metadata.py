import unittest
from unittest.mock import Mock, patch

from app.adapters.activity_metadata import indoor_flag, local_day
from app.adapters.garmin import GarminProvider
from app.schemas import ActivitiesResponse


class ImportMetadataTests(unittest.IsolatedAsyncioTestCase):
    def test_local_day(self):
        self.assertEqual(local_day('20261231'), '2026-12-31')
        self.assertEqual(local_day('2026.01.01 05:00:00'), '2026-01-01')
        self.assertIsNone(local_day(None))
        self.assertIsNone(local_day('2026-02-29'))

    def test_flag(self):
        self.assertTrue(indoor_flag({'trainer': True}))
        self.assertTrue(indoor_flag({'isIndoor': 1}))
        self.assertFalse(indoor_flag({'indoor': 'false'}))
        self.assertIsNone(indoor_flag({'trainer': False, 'hasGps': False}))

    async def test_garmin_year_boundary_and_zero_distance(self):
        provider = GarminProvider(is_cn=True)
        response = Mock(status_code=200)
        response.json.return_value = [
            dict(activityId=1, startTimeGMT='2025-12-31 18:00:00', startTimeLocal='2026-01-01 02:00:00',
                 activityType={'typeKey': 'indoor_cycling'}, distance=0, duration=1800, isIndoor=True),
            dict(activityId=2, distance=0, duration=0),
        ]
        with patch.object(provider, '_ensure_token', return_value={'access_token': 'fake'}), \
             patch('app.adapters.garmin.cffi_requests.get', return_value=response):
            items, cursor, _ = await provider.list_activities({}, None)
        result = ActivitiesResponse(items=items, nextCursor=cursor)
        self.assertEqual(len(result.items), 1)
        self.assertTrue(result.items[0].indoor)
        self.assertEqual(result.items[0].localDate, '2026-01-01')
        self.assertEqual(result.items[0].durationS, 1800)
