import axios from 'axios';
import { pool } from '../config/db.js';

const QUICKCHART_URL = 'https://quickchart.io/chart';

const getBucketExpr = (interval) => {
  if (interval === '6h') {
    return "date_trunc('hour', created_at) - ((EXTRACT(HOUR FROM created_at)::int % 6) * INTERVAL '1 hour')";
  }
  if (interval === '1d') {
    return "date_trunc('day', created_at)";
  }
  return "date_trunc('hour', created_at)";
};

export const handleCombineChart = async (deviceId, totalDays, interval) => {
  try {
    const totalDaysParsed = parseInt(totalDays, 10) || 1;
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - totalDaysParsed);

    const bucketExpr = getBucketExpr(interval);
    const { rows: logs } = await pool.query(
      `SELECT
         ${bucketExpr} AS "sampleDate",
         AVG(temp)::float AS "avgTemp",
         AVG(humid)::float AS "avgHumid",
         AVG(gas)::float AS "avgGas"
       FROM sensor_logs
       WHERE device_id = $1 AND created_at >= $2
       GROUP BY 1
       ORDER BY "sampleDate" ASC
       LIMIT 100`,
      [deviceId, startDate]
    );

    if (logs.length === 0) {
      return '❌ Data log kosong untuk rentang waktu tersebut, tidak bisa membuat grafik.';
    }

    const labelsWaktu = logs.map((log) => {
      const tgl = new Date(log.sampleDate);
      const jam = String(tgl.getHours()).padStart(2, '0');
      const menit = String(tgl.getMinutes()).padStart(2, '0');

      if (interval === '1h') return `${jam}:${menit}`;

      const formatTanggal = tgl.toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'short',
        timeZone: 'Asia/Jakarta'
      });

      if (interval === '6h') return `${formatTanggal} ${jam}:00`;
      return formatTanggal;
    });

    const dataSuhu = logs.map((log) => (log.avgTemp != null ? Number(log.avgTemp.toFixed(1)) : null));
    const dataKelembapan = logs.map((log) => (log.avgHumid != null ? Number(log.avgHumid.toFixed(1)) : null));
    const dataGas = logs.map((log) => (log.avgGas != null ? Math.round(log.avgGas) : null));

    const configuration = {
      type: 'line',
      data: {
        labels: labelsWaktu,
        datasets: [
          {
            label: 'Suhu (°C)',
            data: dataSuhu,
            borderColor: 'rgb(255, 99, 132)',
            backgroundColor: 'rgba(255, 99, 132, 0.1)',
            yAxisID: 'yTemp',
            tension: 0.2,
            pointRadius: logs.length > 50 ? 0 : 3
          },
          {
            label: 'Kelembapan (%)',
            data: dataKelembapan,
            borderColor: 'rgb(54, 162, 235)',
            backgroundColor: 'rgba(54, 162, 235, 0.1)',
            yAxisID: 'yHumid',
            tension: 0.2,
            pointRadius: logs.length > 50 ? 0 : 3
          },
          {
            label: 'Gas (PPM)',
            data: dataGas,
            borderColor: 'rgb(75, 192, 192)',
            backgroundColor: 'rgba(75, 192, 192, 0.1)',
            yAxisID: 'yGas',
            tension: 0.2,
            pointRadius: logs.length > 50 ? 0 : 3
          }
        ]
      },
      options: {
        scales: {
          yTemp: {
            type: 'linear',
            position: 'left',
            title: { display: true, text: 'Suhu (°C)', color: 'rgb(255, 99, 132)' },
            grid: { drawOnChartArea: true }
          },
          yHumid: {
            type: 'linear',
            position: 'right',
            title: { display: true, text: 'Kelembapan (%)', color: 'rgb(54, 162, 235)' },
            grid: { drawOnChartArea: false }
          },
          yGas: {
            type: 'linear',
            position: 'right',
            title: { display: true, text: 'Gas (PPM)', color: 'rgb(75, 192, 192)' },
            grid: { drawOnChartArea: false },
            offset: true
          }
        }
      }
    };

    const response = await axios.post(
      QUICKCHART_URL,
      {
        version: '4',
        width: 800,
        height: 500,
        backgroundColor: 'white',
        format: 'png',
        chart: configuration
      },
      {
        responseType: 'arraybuffer',
        timeout: 15000
      }
    );

    const imageBuffer = Buffer.from(response.data);

    let infoRentang = `${totalDaysParsed} Hari Terakhir`;
    if (totalDaysParsed % 30 === 0) infoRentang = `${totalDaysParsed / 30} Bulan Terakhir`;
    if (totalDaysParsed % 7 === 0 && totalDaysParsed < 30) infoRentang = `${totalDaysParsed / 7} Minggu Terakhir`;

    return {
      imageBuffer,
      caption: `📊 *Grafik Analisis Multivariabel*\n━━━━━━━━━━━━━━━━━━\n🆔 ID Device : *${deviceId}*\n📅 Periode    : *${infoRentang}*\n📈 Kompresi   : Rata-rata per *${interval === '1h' ? 'Jam' : interval === '6h' ? '6 Jam' : 'Hari'}*`
    };
  } catch (err) {
    console.error('[handleCombineChart Error]:', err.message);
    return '❌ Gagal memproses grafik dari database. Silakan coba beberapa saat lagi.';
  }
};
