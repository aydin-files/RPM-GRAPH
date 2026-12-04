# Drivetrain RPM

The dashboard reads the motor encoders configured in FTC Robot Configuration. It records every configured motor port on the Control Hub and Expansion Hub, up to eight on a two-hub robot. In the browser, select any one or two to graph. Opening the local index.html previews an eight-port simulated run.

## Set up the hubs and browser

1. Place DrivetrainRPM.java in your FTC Android Studio project's TeamCode/src/main/java/org/firstinspires/ftc/teamcode/ folder. Put index.html, Rpm.css and Rpm.js under TeamCode/src/main/assets/rpm/. Build and install the updated Robot Controller app.
2. In the active FTC Robot Configuration, give each motor port you want to record a distinct name and select the matching motor type. Plug its encoder cable into the numbered encoder port on the same hub. Each hub's physical ports are numbered **0–3**. A port appears in the picker when it's configured, so check the wiring separately.
3. Join the robot's Control Hub Wi-Fi and open [the RPM graph](http://192.168.43.1:8080/rpm/). Initialize **Drivetrain RPM** to check wiring and raw counts on the Driver Hub. The encoder monitor is read-only. Use your team's regular TeleOp with the logger below to capture a powered run.
4. Under **Motor to graph**, choose a hub and port, such as **Expansion Hub · Port 2**. Leave **Compare with** on **One motor only** to view just that port. To graph two, choose another hub and port in **Compare with**. Hub addresses appear when needed to tell multiple hubs of the same type apart.
5. The browser aligns the pair on the same time axis and shows the latest speed difference. The default display uses speed magnitudes, which works for motors that turn opposite directions. Turn on **Show direction** to see signed motor RPM. **Download graph CSV** saves the visible time window and one RPM column per motor shown. It follows the **Show direction** setting. **All ports CSV** saves signed readings for every recorded port. Download before starting another run. At 10 samples per second, the rolling recording contains about 30 seconds.

## Log inside your team's regular TeleOp

For a LinearOpMode, create the logger during init, then start it after waitForStart(). Call sample() once per loop after your usual motor code. If your TeleOp uses manual hub bulk caching, keep your existing cache clears at the start of each loop.

```java
DrivetrainRPM.EncoderLog encoders = new DrivetrainRPM.EncoderLog(hardwareMap);
try {
    waitForStart();
    if (isStopRequested()) return;
    encoders.start();

    while (opModeIsActive()) {
        // Keep your team's existing controls and motor code here.
        encoders.sample();
    }
} finally {
    encoders.close();
}
```

For an iterative OpMode, construct the logger in init(), start it in start(), call sample() in loop(), and close it in stop(). If you want the Driver Hub to display individual readings too, call encoders.addTelemetry(telemetry) before your usual telemetry.update().

## Check an encoder or customize a gearbox

During **INIT** in the **Drivetrain RPM** diagnostic OpMode, the Driver Hub shows raw encoder positions by port. With the motor idle, check that the count changes when its shaft turns. If the gearbox output turns freely by hand, mark it and record the count before and after several complete turns in the same direction. Divide the absolute count change by the number of turns to get ticks per gearbox output turn.

The code normally gets ticks per turn and rated free speed from the FTC motor type. Use an entry in CALIBRATIONS in DrivetrainRPM.java for a custom gearbox or encoder calibration. Use the exact FTC motor name. Enter the motor name, ticks per gearbox output turn, optional rated RPM, and 1 for each of the last two values.

- Example for a motor with about 530.05 calibrated ticks per gearbox turn and direct drive: new Calibration("exampleMotor", 530.05, 0, 1, 1). Zero rated RPM with a custom tick setting hides the reference.
- With no matching motor profile or custom calibration, the port is listed as needing calibration and its RPM cells are blank.

**Motor RPM** = live encoder ticks per second × 60 ÷ ticks per turn of the motor assembly’s output shaft. The rated free speed is separate from the measured RPM. The report's peak is the highest magnitude measured for the first selected motor in the current run.

REV Core Hex has 288 ticks per output turn and a 125 RPM no-load rating. REV HD Hex has 28 ticks per bare motor turn. With an UltraPlanetary 4:1 and 5:1 cartridge stack, 28 × (76 ÷ 21) × (68 ÷ 13) is about 530.05 ticks per gearbox output turn. [REV Core Hex](https://docs.revrobotics.com/duo-build/motion/motors/core-hex-motor) · [REV HD Hex](https://docs.revrobotics.com/duo-build/motion/motors/hd-hex-motor) · [REV cartridge ratios](https://docs.revrobotics.com/rev-crossover-products/ultraplanetary/cartridge-details)


## goBILDA Yellow Jacket 5203 motor presets

The 5203 family spans 30 to 6,000 RPM at 12 V with no load. Match the SKU to your motor label. Use these values in CALIBRATIONS if the active FTC motor type does not match your motor.

| No-load RPM at 12 V | Internal gearbox ratio | Encoder ticks per output revolution | SKU |
| ---: | ---: | ---: | --- |
| 30 | 188:1 | 5,281.1 | 5203-2402-0188 |
| 43 | 139:1 | 3,895.9 | 5203-2402-0139 |
| 60 | 99.5:1 | 2,786.2 | 5203-2402-0100 |
| 84 | 71.2:1 | 1,993.6 | 5203-2402-0071 |
| 117 | 50.9:1 | 1,425.1 | 5203-2402-0051 |
| 223 | 26.9:1 | 751.8 | 5203-2402-0027 |
| 312 | 19.2:1 | 537.7 | 5203-2402-0019 |
| 435 | 13.7:1 | 384.5 | 5203-2402-0014 |
| 1,150 | 5.2:1 | 145.1 | 5203-2402-0005 |
| 1,620 | 3.7:1 | 103.8 | 5203-2402-0003 |
| 6,000 | 1:1 | 28 | 5203-2402-0001 |

[goBILDA Yellow Jacket catalog](https://www.gobilda.com/yellow-jacket-planetary-gear-motors) · [REV Control Hub connection instructions](https://docs.revrobotics.com/duo-control/hello-robot-java/where-to-program)
