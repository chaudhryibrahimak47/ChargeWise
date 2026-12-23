import gzip
import io
import zipfile
from unittest.mock import Mock,patch
import json
import tempfile
import unittest
from pathlib import Path
import numpy as np
import pandas as pd
from chargewise.download import safe_member,verified_gzip,paginate,stream_download
from chargewise.metadata import validate
from chargewise.preprocess import bounds,integrate
from chargewise.forecast import calendar,direct_features,calibrate,filled
from chargewise.simulate import optimize,known_request,replay,config,training_profile


class DownloadTests(unittest.TestCase):
    def test_safe_archive_paths(self):
        self.assertTrue(safe_member('archive/time series data/caltech/California_Garage_01/a.csv.gz'))
        self.assertFalse(safe_member('archive/time series data/caltech/California_Garage_01/../a.csv.gz'))
        self.assertFalse(safe_member('/archive/time series data/caltech/California_Garage_01/a.csv.gz'))
    def test_gzip_and_truncation(self):
        with tempfile.TemporaryDirectory(dir=Path.cwd()) as tmp:
            path=Path(tmp)/'test.gz';path.write_bytes(gzip.compress(b'header\n123'))
            self.assertTrue(verified_gzip(path));path.write_bytes(path.read_bytes()[:-4]);self.assertFalse(verified_gzip(path))
    def test_interrupted_archive_retries_atomically(self):
        content=io.BytesIO()
        with zipfile.ZipFile(content,'w') as archive: archive.writestr('file.txt','verified')
        data=content.getvalue()
        def response(payload):
            mock=Mock(); mock.__enter__=Mock(return_value=mock); mock.__exit__=Mock(return_value=False)
            mock.headers={'Content-Length':str(len(data))};mock.iter_content.return_value=[payload]
            return mock
        with tempfile.TemporaryDirectory(dir=Path.cwd()) as tmp:
            target=Path(tmp)/'archive.zip'
            with patch('chargewise.download.requests.get',side_effect=[response(data[:10]),response(data)]),patch('chargewise.download.time.sleep'):
                stream_download('https://example.com/archive',target)
            self.assertTrue(zipfile.is_zipfile(target));self.assertFalse(target.with_suffix('.zip.part').exists())
    def test_json_truncated_and_count(self):
        with self.assertRaises(json.JSONDecodeError):json.loads('{"_items":[')
        with self.assertRaises(ValueError):validate({'_items':[]},2)
        row={'sessionID':'a','connectionTime':'2019-01-01'}
        with self.assertRaises(ValueError):validate([row,row],2)
    def test_pagination(self):
        pages={'https://example.com/api':{'_items':[{'sessionID':'a'}], '_meta':{'total':2},'_links':{'next':{'href':'/page2'}}},'https://example.com/page2':{'_items':[{'sessionID':'b'}],'_meta':{'total':2}}}
        self.assertEqual(len(paginate('https://example.com/api',pages.__getitem__)),2)
        pages['https://example.com/page2']['_items']=[{'sessionID':'a'}]
        with self.assertRaises(ValueError):paginate('https://example.com/api',pages.__getitem__)


class EnergyTests(unittest.TestCase):
    def test_dst_both(self):
        s,e=bounds(2019);index=pd.date_range(s,e,freq='h',inclusive='left').tz_convert('America/Los_Angeles')
        self.assertEqual(len(index),8760)
        self.assertEqual(sum(index.strftime('%Y-%m-%d')=='2019-03-10'),23)
        self.assertEqual(sum(index.strftime('%Y-%m-%d')=='2019-11-03'),25)
    def test_conservation_and_gap(self):
        s=pd.Timestamp('2019-01-01T00:00Z');e=s+pd.Timedelta(hours=2)
        t=pd.DatetimeIndex([s+pd.Timedelta(seconds=3540),s+pd.Timedelta(seconds=3660)])
        energy,_,bad,_=integrate(t,[0,.2],s,e)
        np.testing.assert_allclose(energy,[.1,.1]);self.assertFalse(bad.any())
        t=pd.DatetimeIndex([s,s+pd.Timedelta(hours=1)]);energy,_,bad,_=integrate(t,[0,4],s,e)
        self.assertEqual(energy.sum(),0);self.assertTrue(bad[0])
    def test_reset_and_boundary(self):
        s=pd.Timestamp('2019-01-01T00:00Z');e=s+pd.Timedelta(hours=1)
        t=pd.DatetimeIndex([s-pd.Timedelta(seconds=60),s+pd.Timedelta(seconds=60),s+pd.Timedelta(seconds=120)])
        energy,_,bad,_=integrate(t,[0,.2,0],s,e)
        self.assertAlmostEqual(energy.sum(),.1);self.assertFalse(bad[0])


class ForecastTests(unittest.TestCase):
    def test_future_actuals_do_not_change_features(self):
        index=pd.date_range('2019-01-01',periods=350,freq='h',tz='UTC');value=np.arange(350.)
        first=direct_features(value,index,[250]);value[250:]=0
        np.testing.assert_array_equal(first,direct_features(value,index,[250]));self.assertEqual(len(first),24)
    def test_no_redundant_harmonics(self):
        index=pd.date_range('2019-01-01',periods=400,freq='h',tz='UTC');self.assertNotIn('week_sin7',calendar(index,2,7))
    def test_causal_fill(self):
        data=pd.Series([1.,np.nan,100.]);self.assertEqual(filled(data).iloc[1],1.)
    def test_calibration_validation_only(self):
        p=pd.DataFrame({'model':['a']*3,'horizon':[1]*3,'split':['validation','validation','test'],'actual':[1.,3.,100.],'forecast':[2.,2.,2.]})
        result=calibrate(p);self.assertEqual(result.upper80.iloc[-1],3.);self.assertTrue(pd.isna(result.upper80.iloc[0]))


class ScheduleTests(unittest.TestCase):
    def test_arrival_changes_decision(self):
        present=[(4,0,3,4)];prices=np.array([.4,.1,.1]);no=optimize(present,[],prices,4,0,100);with_future=optimize(present,[(8,1,3,4)],prices,4,0,100)
        self.assertLess(no[0],with_future[0]);self.assertLessEqual(with_future[0],4)
    def test_capacity_deadline_shortfall(self):
        power=optimize([(10,0,1,6),(10,0,1,6)],[],np.array([.1,.1]),5,.1,10)
        self.assertLessEqual(sum(power),5.00001);self.assertGreater(20-sum(power),0)
    def test_request_revision_not_early(self):
        start=pd.Timestamp('2019-01-01T00:00Z');v={'estimate':5,'estimated_departure':start+pd.Timedelta(hours=3),'events':[{'modified':start+pd.Timedelta(hours=2),'requested_kwh':20,'planned_departure':start+pd.Timedelta(hours=8)}]}
        self.assertEqual(known_request(v,start)[0],5);self.assertEqual(known_request(v,start+pd.Timedelta(hours=2))[0],20)
    def test_future_actual_arrival_not_used(self):
        start=pd.Timestamp('2019-11-01T07:00Z');end=start+pd.Timedelta(hours=3);profile={h:(5,3) for h in range(24)};settings=config()
        def vehicle(arrival):return {'arrival':arrival,'departure':arrival+pd.Timedelta(hours=3),'estimated_departure':arrival+pd.Timedelta(hours=3),'estimate':5,'events':[],'hypothetical':True}
        pred=pd.DataFrame(columns=['model','split','origin','target','forecast','upper80'])
        one={'a':vehicle(start)};two={**one,'b':vehicle(start+pd.Timedelta(hours=1))}
        l1,_,_=replay(one,start,end,settings,profile,pred,'test','No reservation');l2,_,_=replay(two,start,end,settings,profile,pred,'test','No reservation')
        self.assertAlmostEqual(l1.load_kw.iloc[0],l2.load_kw.iloc[0])


if __name__=='__main__':unittest.main()
