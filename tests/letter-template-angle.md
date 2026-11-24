<!-- An order letter with placeholders; the server fills them in comments too: <<name>>. Example values: John Doe, 1 Main Street, 8000 Springfield. -->
![Logo](<<logo>>)

<<name>>  
<<street>>  
<<postalCode>> <<city>>

<p align="right"><<date>></p>

# Your order <<orderNumber>>

Dear <<name>>,

thank you for your order. These items are on their way to **<<city>>**:

| Item | Quantity | Price |
|------|---------:|------:|
<<?items>>
| <<label>> | <<quantity>> | <<price>> |
<</?items>>

The total of $\sum p_i = <<total>>$ includes tax. Your customer number is `<<customerNumber>>` in our system.

<<?hasNote>>
*Note:* <<note>>
<</?hasNote>>
<<?hasNoNote>>
If you have questions, simply reply to this letter or [track your parcel](<<trackingLink>>).
<</?hasNoNote>>

Kind regards  
<<senderName>>
