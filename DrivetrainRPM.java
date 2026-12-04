package org.firstinspires.ftc.teamcode;

import android.content.Context;

import com.qualcomm.hardware.lynx.LynxModule;
import com.qualcomm.robotcore.eventloop.opmode.LinearOpMode;
import com.qualcomm.robotcore.eventloop.opmode.TeleOp;
import com.qualcomm.robotcore.hardware.DcMotorEx;
import com.qualcomm.robotcore.hardware.HardwareMap;
import com.qualcomm.robotcore.hardware.configuration.typecontainers.MotorConfigurationType;
import com.qualcomm.robotcore.util.WebHandlerManager;

import org.firstinspires.ftc.ftccommon.external.WebHandlerRegistrar;
import org.firstinspires.ftc.robotcore.external.Telemetry;
import org.json.JSONObject;

import java.io.IOException;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Set;

import fi.iki.elonen.NanoHTTPD;

@TeleOp(name = "Drivetrain RPM", group = "Diagnostics")
public class DrivetrainRPM extends LinearOpMode {
    // Optional overrides by FTC motor name: ticks/turn, no-load RPM, driving teeth, driven teeth.
    // Zero ticks uses the configured motor profile. Zero no-load RPM with custom ticks hides the reference.
    private static final Calibration[] CALIBRATIONS = {
        // new Calibration("exampleMotor", 0, 0, 4, 5),
    };

    private static final long INTERVAL_NS = 100_000_000;
    private static final int HISTORY_LIMIT = 301;
    private static volatile EncoderLog currentLog;

    @Override
    public void runOpMode() throws InterruptedException {
        EncoderLog log = new EncoderLog(hardwareMap);
        try {
            while (opModeInInit()) {
                telemetry.addLine("Encoder monitor. Use your regular TeleOp to run mechanisms.");
                telemetry.addLine("Graph: http://192.168.43.1:8080/rpm/");
                log.addTelemetry(telemetry);
                telemetry.update();
                sleep(150);
            }
            waitForStart();
            if (!opModeIsActive()) return;
            log.start();
            while (opModeIsActive()) {
                log.sample();
                log.addTelemetry(telemetry);
                telemetry.update();
                sleep(100);
            }
        } finally {
            log.close();
        }
    }

    /**
     * Create in the OpMode's init phase. Call start(), sample() and close() from
     * the OpMode thread. Sampling reads encoder feedback without changing motor settings.
     */
    public static final class EncoderLog implements AutoCloseable {
        private final List<Channel> channels = new ArrayList<>();
        private final ArrayDeque<Frame> frames = new ArrayDeque<>(HISTORY_LIMIT);
        private final double[] peaks;
        private long startNs;
        private long nextNs;
        private boolean active;

        public EncoderLog(HardwareMap hardwareMap) {
            List<LynxModule> hubs = new ArrayList<>(hardwareMap.getAll(LynxModule.class));
            hubs.sort(Comparator.comparing((LynxModule hub) -> !hub.isParent())
                    .thenComparingInt(LynxModule::getModuleAddress)
                    .thenComparing(LynxModule::getConnectionInfo));
            for (DcMotorEx motor : hardwareMap.getAll(DcMotorEx.class)) {
                int hubIndex = findHub(hubs, motor.getController().getConnectionInfo());
                String label = "Hub unknown";
                if (hubIndex >= 0) {
                    LynxModule hub = hubs.get(hubIndex);
                    String kind = hub.isParent() && hub.getSerialNumber().isEmbedded()
                            ? "Control Hub" : "Expansion Hub";
                    label = kind + " #" + hub.getModuleAddress();
                }
                Set<String> names = hardwareMap.getNamesOf(motor);
                String name = names.isEmpty() ? motor.getDeviceName() : Collections.min(names);
                channels.add(new Channel(motor, name, label, hubIndex));
            }
            channels.sort(Comparator.comparingInt((Channel channel) ->
                            channel.hubIndex < 0 ? Integer.MAX_VALUE : channel.hubIndex)
                    .thenComparingInt(channel -> channel.port)
                    .thenComparing(channel -> channel.name));
            peaks = new double[channels.size()];
            currentLog = this;
        }

        private static int findHub(List<LynxModule> hubs, String connection) {
            for (int index = 0; index < hubs.size(); index++) {
                String hubConnection = hubs.get(index).getConnectionInfo();
                if (connection.equals(hubConnection) || connection.startsWith(hubConnection + ";")) return index;
            }
            return -1;
        }

        public synchronized void start() {
            frames.clear();
            for (int i = 0; i < peaks.length; i++) peaks[i] = 0;
            startNs = System.nanoTime();
            nextNs = startNs;
            active = true;
        }

        public void sample() {
            long now = System.nanoTime();
            if (!active || now - nextNs < 0 || channels.isEmpty()) return;
            nextNs = now + INTERVAL_NS;
            double[] rpm = new double[channels.size()];
            for (int i = 0; i < channels.size(); i++) {
                rpm[i] = channels.get(i).readRpm();
            }
            synchronized (this) {
                if (frames.size() == HISTORY_LIMIT) frames.removeFirst();
                frames.addLast(new Frame((now - startNs) / 1e9, rpm));
                for (int i = 0; i < rpm.length; i++) {
                    if (Double.isFinite(rpm[i])) peaks[i] = Math.max(peaks[i], Math.abs(rpm[i]));
                }
            }
        }

        public void addTelemetry(Telemetry telemetry) {
            if (channels.isEmpty()) {
                telemetry.addLine("Configure motor ports in the active FTC Robot Configuration.");
                return;
            }
            Frame latest = frames.peekLast();
            for (int i = 0; i < channels.size(); i++) {
                Channel channel = channels.get(i);
                String caption = channel.hub + " port " + channel.port + " / " + channel.name;
                if (!active) {
                    telemetry.addData(caption, "%d ticks%s", channel.motor.getCurrentPosition(),
                            channel.ticks > 0 ? "" : " (calibration needed)");
                } else if (latest != null && Double.isFinite(latest.rpm[i])) {
                    telemetry.addData(caption, "%.1f RPM", latest.rpm[i]);
                } else {
                    telemetry.addData(caption, "RPM unavailable");
                }
            }
        }

        @Override
        public synchronized void close() {
            active = false;
        }

        private synchronized String toJson() {
            StringBuilder json = new StringBuilder(24000);
            json.append("{\"active\":").append(active).append(",\"channels\":[");
            for (int i = 0; i < channels.size(); i++) {
                Channel channel = channels.get(i);
                if (i > 0) json.append(',');
                json.append("{\"id\":").append(i).append(",\"hub\":").append(JSONObject.quote(channel.hub))
                        .append(",\"port\":").append(channel.port)
                        .append(",\"name\":").append(JSONObject.quote(channel.name))
                        .append(",\"ticks\":").append(channel.ticks)
                        .append(",\"rated\":").append(channel.rated)
                        .append(",\"factor\":").append(channel.factor)
                        .append(",\"peak\":").append(peaks[i]).append('}');
            }
            json.append("],\"frames\":[");
            boolean first = true;
            for (Frame frame : frames) {
                if (!first) json.append(',');
                first = false;
                json.append('[').append(frame.seconds);
                for (double rpm : frame.rpm) {
                    json.append(',').append(Double.isFinite(rpm) ? Double.toString(rpm) : "null");
                }
                json.append(']');
            }
            return json.append("]}").toString();
        }
    }

    private static final class Channel {
        final DcMotorEx motor;
        final String name;
        final String hub;
        final int hubIndex;
        final int port;
        final double ticks;
        final double rated;
        final double factor;

        Channel(DcMotorEx motor, String name, String hub, int hubIndex) {
            this.motor = motor;
            this.name = name;
            this.hub = hub;
            this.hubIndex = hubIndex;
            this.port = motor.getPortNumber();
            MotorConfigurationType type = motor.getMotorType();
            boolean configured = type != null && !MotorConfigurationType.getUnspecifiedMotorType()
                    .getXmlTag().equals(type.getXmlTag());
            double encoderTicks = configured ? type.getTicksPerRev() : 0;
            double noLoadRpm = configured ? type.getMaxRPM() : 0;
            double outputFactor = 1;
            for (Calibration calibration : CALIBRATIONS) {
                if (!calibration.name.equals(name)) continue;
                if (calibration.ticks > 0) {
                    encoderTicks = calibration.ticks;
                    noLoadRpm = calibration.rated;
                } else if (calibration.rated > 0) {
                    noLoadRpm = calibration.rated;
                }
                outputFactor = (double) calibration.driving / calibration.driven;
                break;
            }
            ticks = positiveOrZero(encoderTicks);
            rated = positiveOrZero(noLoadRpm);
            factor = outputFactor;
        }

        double readRpm() {
            if (ticks == 0) return Double.NaN;
            try {
                return motor.getVelocity() * 60 / ticks;
            } catch (RuntimeException encoderUnavailable) {
                return Double.NaN;
            }
        }
    }

    private static double positiveOrZero(double value) {
        return Double.isFinite(value) && value > 0 ? value : 0;
    }

    private static final class Calibration {
        final String name;
        final double ticks;
        final double rated;
        final int driving;
        final int driven;

        Calibration(String name, double ticks, double rated, int driving, int driven) {
            if (driving <= 0 || driven <= 0) throw new IllegalArgumentException("Use positive gear tooth counts");
            this.name = name;
            this.ticks = positiveOrZero(ticks);
            this.rated = positiveOrZero(rated);
            this.driving = driving;
            this.driven = driven;
        }
    }

    private static final class Frame {
        final double seconds;
        final double[] rpm;

        Frame(double seconds, double[] rpm) {
            this.seconds = seconds;
            this.rpm = rpm;
        }
    }

    @WebHandlerRegistrar
    public static void registerRpmPage(Context context, WebHandlerManager manager) {
        registerAsset(context, manager, "/rpm/", "index.html", "text/html");
        registerAsset(context, manager, "/rpm/index.html", "index.html", "text/html");
        registerAsset(context, manager, "/rpm/Rpm.css", "Rpm.css", "text/css");
        registerAsset(context, manager, "/rpm/Rpm.js", "Rpm.js", "text/javascript");
        manager.register("/rpm/data.json", session -> {
            EncoderLog log = currentLog;
            String data = log == null ? "{\"active\":false,\"channels\":[],\"frames\":[]}" : log.toJson();
            NanoHTTPD.Response response = NanoHTTPD.newFixedLengthResponse(
                    NanoHTTPD.Response.Status.OK, "application/json; charset=utf-8", data);
            response.addHeader("Cache-Control", "no-store");
            return response;
        });
    }

    private static void registerAsset(
            Context context, WebHandlerManager manager, String route, String file, String mime) {
        manager.register(route, session -> {
            try {
                return NanoHTTPD.newChunkedResponse(
                        NanoHTTPD.Response.Status.OK, mime + "; charset=utf-8",
                        context.getAssets().open("rpm/" + file));
            } catch (IOException missingAsset) {
                return NanoHTTPD.newFixedLengthResponse(NanoHTTPD.Response.Status.NOT_FOUND,
                        "text/plain; charset=utf-8", "Missing rpm/" + file + " in TeamCode assets.");
            }
        });
    }
}
